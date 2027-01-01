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
import { boundNode, parseData } from '../../src/lib/utils/docxControlParts';
import { orderedCompat } from '../../src/lib/storage/docxCompat';
import { openAndSave } from '../docxAudit';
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
  const args = [editor.getJSON()] as unknown as Parameters<typeof buildDocx>;
  args[25] = compat; // docxCompat
  return buildDocx(...args);
}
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

// Every control of a part as its id, its text and '=' with its bound value, a placeholder's in '?'.
const APP = '{6668398D-A668-4E3E-A5EB-62B293D839F1}';
const CORE = '{6C3C8BC8-F283-45AE-878A-BAB7291924A1}';
function bound(file: Uint8Array, path = 'document'): string {
  const doc = new DOMParser().parseFromString(part(file, `word/${path}.xml`), 'application/xml');
  return Array.from(doc.getElementsByTagName('w:sdt'), (s) => {
    const pr = s.getElementsByTagName('w:sdtPr')[0], b = Array.from(pr.children).find((c) => c.nodeName === 'w:dataBinding');
    const store = { [CORE]: 'docProps/core.xml', [APP]: 'docProps/app.xml' }[b?.getAttribute('w:storeItemID') ?? ''] ?? 'customXml/item1.xml';
    const node = b && boundNode(parseData(part(file, store))!, b.getAttribute('w:xpath')!, b.getAttribute('w:prefixMappings')!);
    return `${pr.getElementsByTagName('w:id')[0]?.getAttribute('w:val')}[${Array.from(s.getElementsByTagName('w:t'), (t) => t.textContent).join('|')}]${b ? `=${node?.textContent ?? '-'}` : ''}`;
  }).join(' ');
}
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
function fileOf(body: string, data = '', over: { header?: string; notes?: string } = {}): Uint8Array {
  const files: Record<string, string> = {}, ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  if (data) {
    files['customXml/item1.xml'] = `<a:root xmlns:a="urn:a">${data}</a:root>`;
    files['customXml/itemProps1.xml'] = `<ds:datastoreItem ds:itemID="${ID}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"/>`;
  }
  if (over.header) files['word/header1.xml'] = `<w:hdr ${ns}>${over.header}</w:hdr>`;
  if (over.notes) files['word/footnotes.xml'] = `<w:footnotes ${ns}><w:footnote w:id="2">${over.notes}</w:footnote></w:footnotes>`;
  files['word/_rels/document.xml.rels'] = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rH" Type="${REL}/header" Target="header1.xml"/><Relationship Id="rN" Type="${REL}/footnotes" Target="footnotes.xml"/></Relationships>`;
  return docxOf(`${body}<w:sectPr>${over.header ? '<w:headerReference w:type="default" r:id="rH"/>' : ''}</w:sectPr>`, { files });
}
const run = (t: string) => `<w:r><w:t>${t}</w:t></w:r>`;
const table = (rows: string) => `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid>${rows}</w:tbl>`;
const plain = (id: number, name: string, inner: string) => sdt(id, `${bind(name)}<w:text/>`, inner);
const select = (e: Editor, text: string) => { let at = 0; e.state.doc.descendants((n, i) => { if (!at && n.isText && n.text === text) at = i; }); e.commands.setTextSelection(at); return at; };
const retype = (e: Editor, text: string, to: string) => { const at = select(e, text); e.view.dispatch(e.state.tr.insertText(to, at, at + text.length)); };
const copyBlock = (e: Editor, text: string, cut: boolean) => {
  const $at = e.state.doc.resolve(select(e, text)), from = $at.before(), to = $at.after();
  let slice = e.state.doc.slice(from, to);
  e.view.someProp('transformCopied', (f) => { slice = f(slice, e.view); });
  e.view.someProp('transformPasted', (f) => { slice = f(slice, e.view, false); });
  const tr = cut ? e.state.tr.delete(from, to) : e.state.tr;
  e.view.dispatch(tr.replace(tr.doc.content.size, tr.doc.content.size, slice));
};
const TWO = fileOf(plain(1, 'n', p('Ada')) + p('m') + plain(2, 'n', p('Ada')), '<a:n>Ada</a:n>');
const ONE = fileOf(plain(1, 'n', p('Ada')) + p('m'), '<a:n>Ada</a:n>');
const W15 = 'xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"', W14 = 'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"';
const item = (n: number, t: string) => sdt(10 + n, `<w15:repeatingSectionItem ${W15}/>`, `<w:tr>${plain(20 + n, `i[${n}]/a:n`, cell(p(t)))}${cell(p(`x${t}`))}</w:tr>`);
const ROWS = fileOf(p('t') + table(`<w:tr>${cell(p('H'))}${cell(p('I'))}</w:tr>${sdt(5, `<w15:repeatingSection ${W15}/>`, item(1, 'B') + item(2, 'A'))}`) + p('e'), '<a:i><a:n>B</a:n></a:i><a:i><a:n>A</a:n></a:i>');
const KINDS = (() => {
  const date = `<w:date w:fullDate="2024-01-02T00:00:00Z"><w:dateFormat w:val="dd.MM.yyyy"/><w:storeMappedDataAs w:val="date"/></w:date>`;
  const list = '<w:dropDownList w:lastValue="1"><w:listItem w:displayText="One" w:value="1"/><w:listItem w:displayText="Two" w:value="2"/></w:dropDownList>';
  const box = `<w14:checkbox ${W14}><w14:checked w14:val="0"/><w14:checkedState w14:val="2612"/><w14:uncheckedState w14:val="2610"/></w14:checkbox>`;
  return fileOf(`<w:p>${sdt(1, bind('d') + date, run('02.01.2024'))}${sdt(2, bind('l') + list, run('One'))}${sdt(3, bind('c') + box, run('\u2610'))}</w:p>`, '<a:d>2024-01-02</a:d><a:l>1</a:l><a:c>false</a:c>');
})();
const setForms = (e: Editor) => {
  const tr = e.state.tr;
  e.state.doc.descendants((n, i) => { if (n.type.name === 'contentControl') tr.setNodeMarkup(i, null, { ...n.attrs, ...{ date: { date: '2025-03-04', text: '04.03.2025' }, dropdown: { text: 'Two' }, checkbox: { checked: true } }[n.attrs.kind as string] }); });
  e.view.dispatch(tr);
};
const prop = (id: number, store: string, path: string, t: string) => sdt(id, `<w:dataBinding w:prefixMappings="xmlns:d='http://purl.org/dc/elements/1.1/' xmlns:c='http://schemas.openxmlformats.org/${store === APP ? 'officeDocument/2006/extended-properties' : 'package/2006/metadata/core-properties'}'" w:xpath="${path}" w:storeItemID="${store}"/><w:text/>`, p(t));
const PROPS = fileOf(prop(1, CORE, '/c:coreProperties[1]/d:title[1]', 'Plan') + prop(2, APP, '/c:Properties[1]/c:Company[1]', 'Firm') + p('m'));
const field = (t: string) => `<w:r><w:fldChar w:fldCharType="${t}"/></w:r>`;
const TOC = `<w:p>${field('begin')}<w:r><w:instrText> TOC \\o "1-3" </w:instrText></w:r>${field('separate')}${run('Head')}</w:p><w:p>${run('Next')}${field('end')}</w:p>`;
const gallery = (inner: string) => sdt(1, '<w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj>', inner);

type Case = [name: string, file: Uint8Array, edit: ((e: Editor) => void) | undefined, want: string | [string, string][]];
const CASES: Case[] = [
  ['a second control on a value changed elsewhere', TWO, (e) => retype(e, 'Ada', 'Eve'), '1[Eve]=Eve 2[Ada]'],
  ['a control moved, then edited', ONE, (e) => { copyBlock(e, 'Ada', true); retype(e, 'Ada', 'Eve'); }, '1[Eve]=Eve'],
  ['a copy whose original was edited', ONE, (e) => { copyBlock(e, 'Ada', false); retype(e, 'Ada', 'Eve'); }, '1[Eve]=Eve 2[Ada]'],
  ['a recorded deletion', ONE, (e) => { const at = select(e, 'Ada'); e.view.dispatch(e.state.tr.addMark(at, at + 3, e.schema.marks.deletion.create({ author: 'A' }))); }, '1[]='],
  ['a date, a list and a box', KINDS, undefined, '1[02.01.2024]=2024-01-02 2[One]=1 3[\u2610]=false'],
  ['a date, a list and a box set', KINDS, setForms, '1[04.03.2025]=2025-03-04 2[Two]=2 3[\u2612]=true'],
  ['document properties', PROPS, (e) => retype(e, 'Firm', 'Co & Co'), '1[Plan]=Plan 2[Co & Co]=Co & Co'],
  ['a repeated row added', ROWS, (e) => { select(e, 'B'); e.commands.addRowAfter(); retype(e, 'A', 'C'); }, '5[B|xB|C|xA] 11[B|xB] 21[B]=B 12[C|xA] 22[C]=C'],
  ['a repeated row deleted', ROWS, (e) => { select(e, 'B'); e.commands.deleteRow(); }, '5[A|xA] 12[A|xA] 22[A]=A'],
  ['repeated rows sorted', ROWS, (e) => { select(e, 'B'); e.commands.sortTable({ headerRow: true, keys: [{ column: 0, type: 'text', descending: false }] }); }, '5[A|xA|B|xB] 12[A|xA] 22[A]=A 11[B|xB] 21[B]=B'],
  ['two paragraphs in a plain cell', fileOf(table(`<w:tr>${plain(1, 'n', cell(p('Ada')))}${cell(p('x'))}</w:tr>`), '<a:n>Ada</a:n>'), (e) => { e.commands.setTextSelection(select(e, 'Ada') + 1); e.commands.splitBlock(); }, '1[A|da]'],
  ['contents beside other text', fileOf(gallery(p('Contents') + TOC + p('after') + p('more')) + p('m')), undefined, '1[Contents|Head|1|Next|1|after|more]'],
  ['contents in a cell', fileOf(table(`<w:tr>${cell(gallery(TOC))}${cell(p('x'))}</w:tr>`)), undefined, '1[Head|Next]'],
  ['a break in a plain text', fileOf(`<w:p>${sdt(1, '<w:text w:multiLine="1"/>', '<w:r><w:t>a</w:t><w:br/><w:t>b</w:t></w:r>')}</w:p>`), undefined, '1[a|b]'],
  ['a header and a note', fileOf(`<w:p>${run('m')}<w:r><w:footnoteReference w:id="2"/></w:r></w:p>`, '<a:n>Ada</a:n>', {
    header: sdt(1, '', p('h') + plain(2, 'n', p('Ada'))) + `<w:p>${sdt(3, '', run('rich'))}${run('t')}</w:p>`,
    notes: `<w:p><w:r><w:footnoteRef/></w:r>${plain(4, 'n', run('Ada'))}${run('t')}</w:p>${sdt(5, '', p('second'))}`,
  }), undefined, [['header1', '1[h|Ada] 2[Ada]=Ada 3[rich]'], ['footnotes', '4[Ada]=Ada 5[second]']]],
];

describe('DOCX content controls', () => {
  it.each(CASES)('keep their text and data: %s', async (_name, file, edit, want) => {
    const { bytes } = await openAndSave(file, 'docx', edit && ((e) => edit(e)));
    for (const [path, controls] of typeof want === 'string' ? [['document', want]] : want) expect(bound(bytes, path)).toBe(controls);
    if (hasXmllint) expect(validateDocx(unzipSync(bytes))).toEqual([]);
  });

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

  it('keep the page break before their contents on a second save', async () => {
    const titled = gallery(p('Contents').replace('<w:p>', '<w:p><w:pPr><w:pageBreakBefore/></w:pPr>') + TOC);
    const once = await openAndSave(fileOf(p('m') + titled));
    for (const { files } of [once, await openAndSave(once.bytes)]) expect(strFromU8(files['word/document.xml']).match(/<w:pageBreakBefore\/>/g)).toHaveLength(1);
  });

  it('keep the look of their contents\' heading and the empty line the field ends in', async () => {
    const heading = '<w:p><w:pPr><w:spacing w:after="120"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="225588"/><w:sz w:val="36"/></w:rPr><w:t>Contents</w:t></w:r></w:p>';
    const once = await openAndSave(fileOf(p('m') + gallery(heading + TOC.replace(field('end'), '') + `<w:p>${field('end')}</w:p>`) + p('after')));
    for (const { files } of [once, await openAndSave(once.bytes)]) {
      const xml = strFromU8(files['word/document.xml']);
      const control = xml.slice(xml.indexOf('<w:sdt>'), xml.lastIndexOf('</w:sdt>'));
      expect(control.match(/<w:sdt>/g)).toHaveLength(1);
      expect(control.slice(0, control.indexOf('Contents<'))).toMatch(/w:after="120"[\s\S]*w:val="center"[\s\S]*w:val="225588"[\s\S]*w:val="36"/);
      expect(control.match(/<w:p>|<w:p\/>/g)).toHaveLength(4);
    }
  });

  it('leave nothing in an ODT', async () => {
    const files = unzipSync(await buildOdt(open(FILE).editor.getJSON() as never) as Uint8Array);
    expect(strFromU8(files['content.xml'])).not.toMatch(/sdt|c3|storeItem/i);
  });

  it('of a line stay without anything in them, in the text, a cell and a box', async () => {
    const line = (n: number) => `<w:p><w:r><w:t>a</w:t></w:r>${sdt(n, '<w:text/>', '')}<w:r><w:t>b</w:t></w:r>${sdt(n + 1, '', '<w:r><w:rPr><w:b/></w:rPr><w:t/></w:r>')}</w:p>`;
    const box = `<w:p><w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:shape style="width:300pt;height:100pt"><v:textbox><w:txbxContent>${line(5)}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`;
    const file = docxOf(`${line(1)}<w:p>${sdt(7, '<w:text/>', '')}</w:p><w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr>${cell(line(3))}</w:tr></w:tbl>${box}`);
    const expected = ['1:p:', '2:p:', '7:p:', '3:p:', '4:p:', '5:p:', '6:p:'];
    const first = await save(open(file));
    expect([...new Set(controls(first))]).toEqual(expected);
    if (hasXmllint) expect(validateDocx(unzipSync(first)).join('\n')).toBe('');
    const again = open(first);
    expect([...new Set(controls(await save(again)))]).toEqual(expected);
    expect(again.editor.state.doc.firstChild!.textContent).toBe('ab');
  });

  it('pasted into an empty paragraph hold all of what was copied', async () => {
    const lines = (n: number) => ['one', 'two', 'three'].slice(0, n).map((t) => p(t)).join('');
    for (const [n, target, kept] of [[3, '', 'one|two|three'], [1, '', 'one'], [3, 'x', 'two|three']] as const) {
      const doc = open(docxOf(`${sdt(1, '', lines(n))}<w:p><w:r><w:t>between</w:t></w:r></w:p>${target ? p(target) : '<w:p/>'}<w:p><w:r><w:t>end</w:t></w:r></w:p>`));
      const { view, commands } = doc.editor;
      const starts: number[] = [];
      doc.editor.state.doc.forEach((_, pos) => { starts.push(pos); });
      commands.setTextSelection({ from: 1, to: starts[n] - 1 });
      const { dom } = view.serializeForClipboard(view.state.selection.content());
      commands.setTextSelection(starts[n + 1] + 1 + target.length);
      view.pasteHTML(dom.innerHTML, {} as never);
      expect(controls(await save(doc)).map((c) => c.split(':').pop())).toEqual([lines(n).match(/(?<=>)\w+(?=<\/w:t)/g)!.join('|'), kept]);
    }
  });
});

// Word shows the data on opening (measured); an empty value or a missing part leaves the text.
it('shows the data a plain-text control is bound to, and keeps both across two saves', async () => {
  const with_ = (change: (files: Record<string, Uint8Array>) => void, from = FILE) => { const files = unzipSync(from); change(files); return zipSync(files); };
  const data = (name: string, town: string) => strToU8(`<a:root xmlns:a="urn:a"><a:name>${name}</a:name><a:town>${town}</a:town></a:root>`);
  const texts = (file: Uint8Array) => controls(file).filter((c) => /^[24]:/.test(c)).map((c) => c.split(':')[2]);
  const cases: [Uint8Array, string[]][] = [
    [FILE, ['Ada', 'Bonn']],
    [with_((f) => { f['customXml/item1.xml'] = data('Grace', 'Kiel\nUlm'); }), ['Grace', 'Kiel|Ulm']],
    [with_((f) => { f['customXml/item1.xml'] = data('', ' '); }), ['Ada', 'Bonn']],
    [with_((f) => { delete f['customXml/item1.xml']; }), ['Ada', 'Bonn']],
    [with_((f) => { f['customXml/item1.xml'] = data('Grace', 'Bonn'); f['word/document.xml'] = strToU8(strFromU8(f['word/document.xml']).replace(`${bind('name')}<w:text/>`, `<w:showingPlcHdr/>${bind('name')}<w:text/>`)); }), ['Grace', 'Bonn']],
  ];
  for (const [file, want] of cases) {
    let out = file;
    for (let i = 0; i < 2; i++) {
      out = await save(open(out));
      expect(texts(out)).toEqual(want);
      expect(part(out, 'word/document.xml').match(/<w:dataBinding /g)).toHaveLength(2);
      expect(part(out, 'word/document.xml')).not.toContain('showingPlcHdr');
      const item = Object.keys(unzipSync(out)).find((n) => /^customXml\/item\d+\.xml$/.test(n));
      expect(item ? part(out, item) : '').toBe(part(file, 'customXml/item1.xml'));
    }
  }
});

it('a control filled in shows its placeholder again once emptied, after any number of saves', async () => {
  const files = unzipSync(FILE);
  const inline = (id: number, pr: string, text: string) => sdt(id, `${pr}<w:text/>`, `<w:r><w:t>${text}</w:t></w:r>`);
  const named = (name: string) => `<w:placeholder><w:docPart w:val="${name}"/></w:placeholder>`;
  files['word/document.xml'] = strToU8(part(docxOf(`<w:p>${inline(1, named('Hint'), 'Ada')}${inline(2, '', 'Bonn')}${inline(3, named('Gone'), 'Eve')}</w:p>`), 'word/document.xml'));
  let doc = open(zipSync(files));
  const shown = () => { const out: [string, string][] = []; doc.editor.state.doc.descendants((n) => { if (n.type.name === 'contentControl') out.push([n.attrs.text, n.attrs.placeholder]); }); return out; };
  const fill = (text: string) => { const at: number[] = []; doc.editor.state.doc.descendants((n, i) => { if (n.type.name === 'contentControl') at.push(i); }); for (const i of at) doc.editor.commands.updateContentControl({ text }, i); };
  expect(shown()).toEqual([['Ada', 'Type here'], ['Bonn', ''], ['Eve', '']]);
  fill('');
  const empty = shown();
  // One without a placeholder of its own gets a prompt, so that something is left to press.
  expect(empty.every(([text, hint]) => !text && hint)).toBe(true);
  expect(empty[0][1]).toBe('Type here');
  for (const text of ['Zoe', 'Max', '']) {
    fill(text);
    const file = await save(doc);
    if (hasXmllint) expect(validateDocx(unzipSync(file))).toEqual([]);
    doc = open(file);
    expect(shown()).toEqual(empty.map(([, hint]) => [text, hint]));
  }
});
