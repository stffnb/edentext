// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Fields the editor has no model for: kept as one foreignField atom showing the file's
// cached result, written back as they came to their own format, as text to the other.
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { EMPTY_HF_SET } from '../../src/lib/storage/headerFooter';
import { docxOf } from '../docxFixture';
import { rtfDocument } from '../../src/lib/export/rtf';
import { importRtf } from '../../src/lib/import/rtf';
import { Editor, getSchema, generateHTML, generateJSON } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { setDocInfo, DOC_INFO_KINDS, DOC_INFO_EMPTY_EVENT, type DocInfo } from '../../src/lib/editor/extensions/docInfoField';
import { insertDocInfo } from '../../src/lib/components/toolbar/docInfoLabel';
import { hasXmllint, validateOdt, validateDocx } from '../schemaValidate';

type N = any;

const r = (x: string) => `<w:r>${x}</w:r>`;
const t = (s: string) => r(`<w:t xml:space="preserve">${s}</w:t>`);
const fc = (type: string) => r(`<w:fldChar w:fldCharType="${type}"/>`);
const it_ = (s: string) => r(`<w:instrText xml:space="preserve">${s}</w:instrText>`);
const complex = (instr: string, result: string) => fc('begin') + it_(` ${instr} `) + fc('separate') + t(result) + fc('end');
const simple = (instr: string, result: string) => `<w:fldSimple w:instr=" ${instr.replace(/"/g, '&quot;')} ">${t(result)}</w:fldSimple>`;

const NSO = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"'
  + ' xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"'
  + ' xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:ooow="http://openoffice.org/2004/writer"';
const odtOf = (body: string) => zipSync({
  mimetype: strToU8('application/vnd.oasis.opendocument.text'),
  'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${NSO}><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
});

// Every inline node of a document, notes and cells included.
function inline(node: N, out: N[] = []): N[] {
  if (node?.type === 'text' || (node?.type && !node.content && node.type !== 'paragraph')) out.push(node);
  for (const c of node?.content ?? []) inline(c, out);
  return out;
}
const fieldsOf = (doc: N) => inline(doc).filter((n) => n.type === 'foreignField');
// What the reader sees: text and every atom's shown text, in order.
const shown = (doc: N) => inline(doc).map((n) => n.type === 'text' ? n.text : n.attrs?.text ?? '').join('');

const DOCX_FIELDS: [string, string][] = [
  ['AUTHOR "Jane Doe"', 'Jane Doe'], ['FILENAME \\p', 'C:\\report.docx'], ['TITLE "Annual report"', 'Annual report'],
  ['DOCPROPERTY Company \\* MERGEFORMAT', 'ACME'], ['SECTIONPAGES', '7'],
  ['CREATEDATE \\@ "dd.MM.yyyy"', '01.02.2020'], ['IF 1 = 1 "yes" "no"', 'yes'],
  ['SEQ Equation \\r 4', '4'], ['STYLEREF "Heading 1"', 'Introduction'],
  ['ADDIN ZOTERO_ITEM CSL_CITATION {"citationID":"a1"}', '(Doe 2020)'],
];

describe.each([['complex', complex], ['simple', simple]] as const)('a DOCX %s field the editor has no model for', (_kind, field) => {
  it.each(DOCX_FIELDS)('%s stays one field through DOCX and shows its result through ODT', async (instr, result) => {
    const doc = importDocx(docxOf(`<w:p>${t('A ')}${field(instr, result)}${t(' B')}</w:p>`)).content as N;
    expect(shown(doc)).toBe(`A ${result} B`);
    expect(fieldsOf(doc)).toEqual([expect.objectContaining({ attrs: expect.objectContaining({ format: 'docx', code: instr, text: result }) })]);
    const viaDocx = importDocx(await buildDocx(doc)).content;
    expect(fieldsOf(viaDocx).map((f) => f.attrs)).toEqual(fieldsOf(doc).map((f) => f.attrs));
    const viaOdt = importOdt(await buildOdt(doc)).content;
    expect(shown(viaOdt)).toBe(`A ${result} B`);
  });
});

const ODF_FIELDS: [string, string][] = [
  ['<text:author-name text:fixed="false">Jane Doe</text:author-name>', 'Jane Doe'],
  ['<text:file-name text:display="path">/home/a/</text:file-name>', '/home/a/'],
  ['<text:user-defined text:name="Company">ACME</text:user-defined>', 'ACME'],
  ['<text:page-number text:select-page="next">4</text:page-number>', '4'],
  ['<text:variable-get text:name="v" text:display="value">val</text:variable-get>', 'val'],
  ['<text:user-field-get text:name="uf">ufv</text:user-field-get>', 'ufv'],
  ['<text:conditional-text text:condition="ooow:1==1" text:string-value-if-true="yes" text:string-value-if-false="no" text:current-value="true">yes</text:conditional-text>', 'yes'],
  ['<text:chapter text:display="name" text:outline-level="1">Introduction</text:chapter>', 'Introduction'],
  ['<text:sequence text:name="Equation" text:formula="ooow:Equation+2" style:num-format="1">4</text:sequence>', '4'],
  ['<text:hidden-text text:condition="ooow:x==1" text:string-value="secret" text:is-hidden="false">secret</text:hidden-text>', 'secret'],
  ['<text:hidden-text text:condition="ooow:x==0" text:string-value="secret" text:is-hidden="true">secret</text:hidden-text>', ''],
];

// Title, author, file name, …: a live field of its own, written as the same field to either
// format; with no document values known (outside the app) it shows the file's cached one.
const DOC_INFO: [string, string, string, string][] = [
  ['title', 'TITLE', '<text:title>Annual report</text:title>', 'Annual report'],
  ['author', 'AUTHOR \\* MERGEFORMAT', '<text:initial-creator>Jane Doe</text:initial-creator>', 'Jane Doe'],
  ['subject', 'SUBJECT', '<text:subject>Finance</text:subject>', 'Finance'],
  ['keywords', 'KEYWORDS', '<text:keywords>a, b</text:keywords>', 'a, b'],
  ['description', 'COMMENTS', '<text:description>Draft</text:description>', 'Draft'],
  ['fileName', 'FILENAME', '<text:file-name text:display="name-and-extension">report.odt</text:file-name>', 'report.odt'],
];
const infoOf = (doc: N) => inline(doc).filter((n) => n.type === 'docInfoField').map((n) => [n.attrs.kind, n.attrs.text]);

describe('a document information field', () => {
  it.each(DOC_INFO)('%s is read from both formats and written back as a field to either', async (kind, instr, el, value) => {
    const fromDocx = importDocx(docxOf(`<w:p>${t('A ')}${complex(instr, value)}${t(' B')}</w:p>`)).content as N;
    const fromOdt = importOdt(odtOf(`<text:p>A ${el} B</text:p>`)).content as N;
    for (const doc of [fromDocx, fromOdt]) {
      expect(infoOf(doc)).toEqual([[kind, value]]);
      expect(fieldsOf(doc)).toEqual([]);
      expect(infoOf(importDocx(await buildDocx(doc)).content)).toEqual([[kind, value]]);
      expect(infoOf(importOdt(await buildOdt(doc)).content)).toEqual([[kind, value]]);
    }
  });

  // Every kind goes in, set or not; only an unset property (never the file name) says so.
  it.each(DOC_INFO_KINDS.flatMap((k) => [[k, ''], [k, 'Value']] as const))('inserts %s with value "%s" and notices an empty one', (kind, value) => {
    setDocInfo({ ...Object.fromEntries(DOC_INFO_KINDS.map((k) => [k, ''])), fileName: 'a.odt', [kind]: value } as DocInfo);
    const editor = new Editor({ extensions, content: '<p>x</p>' });
    const told: string[] = [];
    const on = (e: Event) => told.push((e as CustomEvent<{ kind: string }>).detail.kind);
    window.addEventListener(DOC_INFO_EMPTY_EVENT, on);
    insertDocInfo(editor, kind);
    window.removeEventListener(DOC_INFO_EMPTY_EVENT, on);
    expect(infoOf(editor.getJSON() as N).map(([k]) => k)).toEqual([kind]);
    expect(told).toEqual(value || kind === 'fileName' ? [] : [kind]);
    editor.destroy();
  });

  it('keeps a file name without its extension as such through ODT', async () => {
    const doc = importOdt(odtOf('<text:p><text:file-name text:display="name">report</text:file-name></text:p>')).content as N;
    const back = importOdt(await buildOdt(doc)).content as N;
    expect(inline(back).find((n) => n.type === 'docInfoField')?.attrs).toMatchObject({ kind: 'fileName', display: 'name' });
  });
});

// The page number and count are fields the editor keeps live in the body as in a zone,
// written back as the same field to either format.
describe('a page number or count in the body', () => {
  const kinds = (doc: N) => inline(doc).filter((n) => n.type === 'pageNumber' || n.type === 'pageCount').map((n) => n.type);
  it.each([
    ['DOCX complex', () => importDocx(docxOf(`<w:p>${t('A ')}${complex('PAGE', '3')}${t(' / ')}${complex('NUMPAGES', '7')}</w:p>`))],
    ['DOCX simple', () => importDocx(docxOf(`<w:p>${t('A ')}${simple('PAGE \\* MERGEFORMAT', '3')}${t(' / ')}${simple('NUMPAGES', '7')}</w:p>`))],
    ['ODT', () => importOdt(odtOf('<text:p>A <text:page-number text:select-page="current">3</text:page-number> / <text:page-count>7</text:page-count></text:p>'))],
  ])('from %s is a live field through both formats', async (_from, read) => {
    const doc = read().content as N;
    expect(kinds(doc)).toEqual(['pageNumber', 'pageCount']);
    expect(fieldsOf(doc)).toEqual([]);
    expect(kinds(importDocx(await buildDocx(doc)).content)).toEqual(['pageNumber', 'pageCount']);
    expect(kinds(importOdt(await buildOdt(doc)).content)).toEqual(['pageNumber', 'pageCount']);
  });

  const PAGE = { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } };
  // `\*` and style:num-format give one field a format apart from its section's.
  it('keeps a number format of its own, in a header and a body, through every format', async () => {
    const formats = (d: N) => inline(d).filter((n) => /^page(Number|Count)$/.test(n.type)).map((n) => `${n.type} ${n.attrs?.format ?? ''}`);
    const line = `<w:p>${complex('PAGE  \\* ROMAN  \\* MERGEFORMAT', 'III')}${simple('PAGE \\* roman', 'iii')}${complex('PAGE \\*Alphabetic', 'C')}${simple('PAGE \\* alphabetic', 'c')}`
      + `${simple('PAGE \\* Arabic', '3')}${simple('NUMPAGES \\* ROMAN', 'VII')}${simple('PAGE', '3')}</w:p>`;
    const doc = importDocx(docxOf(line)).content as N;
    const all = ['pageNumber I', 'pageNumber i', 'pageNumber AA', 'pageNumber aa', 'pageNumber 1', 'pageCount I', 'pageNumber '];
    expect(formats(doc)).toEqual(all);
    const hf = { ...EMPTY_HF_SET, header: doc, pageCount: 7 };
    for (const back of [importDocx(await buildDocx(doc, undefined, 'portrait', hf)), importOdt(await buildOdt(doc, undefined, 'portrait', hf))]) {
      expect([formats(back.content), formats(back.header)]).toEqual([all, all]);
    }
    expect(formats(importRtf(strToU8(rtfDocument(getSchema(extensions).nodeFromJSON(doc), PAGE, { title: '' }))).content)).toEqual(all);
    const dash = importDocx(docxOf(`<w:p>${simple('PAGE \\* ArabicDash', '- 3 -')}</w:p>`)).content as N;
    expect(formats(importDocx(await buildDocx(dash)).content)).toEqual(['pageNumber -1-']);
    expect(strFromU8(unzipSync(await buildOdt(dash))['content.xml'])).toMatch(/- <text:page-number[^>]*style:num-format="1"[^>]*>1<\/text:page-number> -/);
  });
});

// A mail-merge field names a column of the data source: DOCX MERGEFIELD, ODF
// text:database-display, either written as the other format's own field.
describe('a mail-merge field', () => {
  const merges = (doc: N) => inline(doc).filter((n) => n.type === 'mergeField').map((n) => n.attrs.name);
  it.each([
    ['DOCX complex', () => importDocx(docxOf(`<w:p>${t('Dear ')}${complex('MERGEFIELD "First Name" \\* MERGEFORMAT', '«First Name»')}${t(' ')}${complex('MERGEFIELD Last', '«Last»')}</w:p>`))],
    ['DOCX simple', () => importDocx(docxOf(`<w:p>${t('Dear ')}${simple('MERGEFIELD "First Name"', '«First Name»')}${t(' ')}${simple('MERGEFIELD Last \\b "Mr "', '')}</w:p>`))],
    ['ODT', () => importOdt(odtOf('<text:p>Dear <text:database-display text:table-name="Sheet1" text:table-type="table" text:column-name="First Name" text:database-name="Addresses">&lt;First Name&gt;</text:database-display> '
      + '<text:database-display text:table-name="" text:table-type="table" text:column-name="Last">«Last»</text:database-display></text:p>'))],
  ])('from %s keeps its column through both formats and across them', async (_from, read) => {
    const doc = read().content as N;
    expect(merges(doc)).toEqual(['First Name', 'Last']);
    expect(fieldsOf(doc)).toEqual([]);
    expect(shown(doc)).toBe('Dear  ');
    const viaDocx = importDocx(await buildDocx(doc)).content as N;
    const viaOdt = importOdt(await buildOdt(doc)).content as N;
    for (const back of [viaDocx, viaOdt, importOdt(await buildOdt(viaDocx)).content, importDocx(await buildDocx(viaOdt)).content]) {
      expect(merges(back)).toEqual(['First Name', 'Last']);
    }
    // Each format keeps what it alone carries: the DOCX switches, the ODF source.
    const own = _from === 'ODT' ? viaOdt : viaDocx;
    expect(inline(own).filter((n) => n.type === 'mergeField').map((n) => n.attrs)).toEqual(inline(doc).filter((n) => n.type === 'mergeField').map((n) => n.attrs));
  });

  it('shows its name, or the previewed record\'s value', async () => {
    const { setMergeRecord } = await import('../../src/lib/editor/extensions/mergeField');
    const editor = new Editor({ element: document.body.appendChild(document.createElement('div')), extensions, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Dear ' }] }] } });
    editor.chain().focus('end').insertMergeField('Name').run();
    expect(editor.getText()).toBe('Dear «Name»');
    setMergeRecord({ NAME: 'Ada' }, editor);
    expect(editor.view.dom.textContent).toBe('Dear Ada');
    setMergeRecord(null, editor);
    expect(editor.view.dom.textContent).toBe('Dear «Name»');
    editor.destroy();
  });
});

describe('an ODF field the editor has no model for', () => {
  it.each(ODF_FIELDS)('%s stays one field through ODT and shows its result through DOCX', async (el, result) => {
    const doc = importOdt(odtOf(`<text:p>A ${el} B</text:p>`)).content as N;
    expect(shown(doc)).toBe(`A ${result} B`);
    const [field] = fieldsOf(doc);
    expect(field?.attrs).toMatchObject({ format: 'odf', text: result });
    const viaOdt = importOdt(await buildOdt(doc)).content;
    expect(fieldsOf(viaOdt).map((f) => f.attrs)).toEqual(fieldsOf(doc).map((f) => f.attrs));
    const viaDocx = importDocx(await buildDocx(doc)).content;
    expect(shown(viaDocx)).toBe(`A ${result} B`);
  });

  it.skipIf(!hasXmllint)('writes schema-valid parts in both formats', async () => {
    const decls = '<text:variable-decls><text:variable-decl office:value-type="string" text:name="v"/></text:variable-decls>'
      + '<text:user-field-decls><text:user-field-decl office:value-type="string" office:string-value="ufv" text:name="uf"/></text:user-field-decls>';
    const odf = importOdt(odtOf(`${decls}<text:p>${[...ODF_FIELDS.map(([el]) => el), ...DOC_INFO.map((d) => d[2])].join(' ')}</text:p>`)).content as N;
    expect(validateOdt(unzipSync(await buildOdt(odf))).join('\n\n')).toBe('');
    const docx = importDocx(docxOf(`<w:p>${[...DOCX_FIELDS, ...DOC_INFO.map((d) => [d[1], d[3]])].map(([i, res]) => complex(i, res)).join('')}</w:p>`)).content as N;
    expect(validateDocx(unzipSync(await buildDocx(docx))).join('\n\n')).toBe('');
  });

  it('carries the declaration it reads back into office:text', async () => {
    const decls = '<text:user-field-decls><text:user-field-decl office:value-type="string" office:string-value="ufv" text:name="uf"/></text:user-field-decls>';
    const doc = importOdt(odtOf(`${decls}<text:p><text:user-field-get text:name="uf">ufv</text:user-field-get></text:p>`)).content;
    const xml = strFromU8(unzipSync(await buildOdt(doc as N))['content.xml']);
    expect(xml).toMatch(/<text:user-field-decls><text:user-field-decl [^>]*text:name="uf"/);
    expect(xml).toContain('<text:user-field-get text:name="uf">ufv</text:user-field-get>');
  });
});

// A field that shows nothing — a hidden ODF one, a DOCX one without a result — stays in the
// document, empty on the page, and goes back to its own format as it came.
describe('a field that shows nothing', () => {
  const vdecl = '<text:variable-decls><text:variable-decl office:value-type="string" text:name="v"/></text:variable-decls>';
  it.each([
    ['ODF text:display="none"', () => importOdt(odtOf(`${vdecl}<text:p>A <text:variable-set text:name="v" office:value-type="string" office:string-value="x" text:display="none">x</text:variable-set>B <text:variable-get text:name="v" text:display="value">x</text:variable-get></text:p>`)), 'A B x'],
    ['DOCX TC without w:separate', () => importDocx(docxOf(`<w:p>${t('A ')}${fc('begin')}${it_(' TC "Entry" \\l 1 ')}${fc('end')}${t('B x')}</w:p>`)), 'A B x'],
    ['DOCX field with an empty result', () => importDocx(docxOf(`<w:p>${t('A ')}${fc('begin')}${it_(' SET v "x" ')}${fc('separate')}${fc('end')}${t('B x')}</w:p>`)), 'A B x'],
    ['DOCX simple field without runs', () => importDocx(docxOf(`<w:p>${t('A ')}<w:fldSimple w:instr=" ASK v &quot;Value?&quot; "/>${t('B x')}</w:p>`)), 'A B x'],
  ])('%s', async (_name, read, want) => {
    const doc = read().content as N;
    expect(shown(doc)).toBe(want);
    const fields = fieldsOf(doc);
    expect(fields[0]?.attrs.text).toBe('');
    const own = fields[0].attrs.format === 'odf' ? importOdt(await buildOdt(doc)) : importDocx(await buildDocx(doc));
    expect(fieldsOf(own.content).map((f) => f.attrs)).toEqual(fields.map((f) => f.attrs));
    const other = fields[0].attrs.format === 'odf' ? importDocx(await buildDocx(doc)) : importOdt(await buildOdt(doc));
    expect(shown(other.content)).toBe(want);
  });
  it('keeps the hidden variable-set\'s definition for LibreOffice', async () => {
    const doc = importOdt(odtOf(`${vdecl}<text:p><text:variable-set text:name="v" office:value-type="string" office:string-value="x" text:display="none">x</text:variable-set></text:p>`)).content as N;
    const xml = strFromU8(unzipSync(await buildOdt(doc))['content.xml']);
    expect(xml).toMatch(/<text:variable-set [^>]*text:display="none"[^>]*>x<\/text:variable-set>/);
    expect(xml).toMatch(/<text:variable-decl [^>]*text:name="v"/);
  });
  // "ab[F]cd": the keys step over the empty field, so the browser's own move or deletion
  // acts on the letter beyond it.
  it.each([
    ['ArrowRight', 3, 4], ['ArrowLeft', 4, 3], ['Backspace', 4, 3], ['Delete', 3, 4],
  ])('%s passes over it', (key, from, to) => {
    const field = { type: 'foreignField', attrs: { format: 'docx', code: 'TC "x"', text: '' } };
    const ed = new Editor({ extensions, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ab' }, field, { type: 'text', text: 'cd' }] }] } });
    const before = ed.state.doc;
    ed.commands.setTextSelection(from);
    ed.view.someProp('handleKeyDown', (f) => f(ed.view, new KeyboardEvent('keydown', { key })));
    expect(ed.state.doc.eq(before)).toBe(true);
    expect(ed.state.selection.head).toBe(to);
    ed.destroy();
  });
  // The paragraph's text is hidden text while its condition holds; the field keeps the condition.
  it.each([['true', true], ['false', false]])('a text:hidden-paragraph with is-hidden="%s"', async (isHidden, hidden) => {
    const doc = importOdt(odtOf(`<text:p>A <text:hidden-paragraph text:condition="ooow:x==1" text:is-hidden="${isHidden}"/>B</text:p><text:p>C</text:p>`)).content as N;
    const runsHidden = (d: N) => inline(d.content[0]).map((n) => !!n.marks?.some((m: N) => m.type === 'textStyle' && m.attrs.hidden));
    expect(shown(doc)).toBe('A BC');
    expect(fieldsOf(doc).map((f) => f.attrs.code)).toEqual([expect.stringContaining('text:condition="ooow:x==1"')]);
    expect(runsHidden(doc)).toEqual([hidden, hidden, hidden]);
    expect(inline(doc.content[1]).some((n) => n.marks?.length)).toBe(false);
    const back = importOdt(await buildOdt(doc)).content as N;
    expect(fieldsOf(back).map((f) => f.attrs)).toEqual(fieldsOf(doc).map((f) => f.attrs));
    expect(runsHidden(back)).toEqual([hidden, hidden, hidden]);
  });
  it('drops a PRIVATE field without a result, as before', () => {
    expect(fieldsOf(importDocx(docxOf(`<w:p>${fc('begin')}${it_(' PRIVATE "x" ')}${fc('end')}${t('B')}</w:p>`)).content)).toEqual([]);
  });
});

// Copy and paste carry a field as HTML: it comes back whole, its instruction included.
it('parses back from the HTML a copy carries', () => {
  const field = { type: 'foreignField', attrs: { format: 'odf', code: '<text:title>T &amp; "x"</text:title>', decl: null, text: 'T & "x"' } };
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [field] }] };
  const back = generateJSON(generateHTML(doc, extensions), extensions) as N;
  expect(fieldsOf(back).map((f) => f.attrs)).toEqual([field.attrs]);
});

// Nesting, paragraphs and changes around a field must neither show text twice nor lose it.
describe('a DOCX field among others', () => {
  const read = (body: string) => importDocx(docxOf(body)).content as N;
  it('shows only the outer result where a field sits in another\'s instruction', () => {
    const doc = read(`<w:p>${t('A ')}${fc('begin')}${it_(' IF ')}${fc('begin')}${it_(' MERGEFIELD x ')}${fc('separate')}${t('a')}${fc('end')}${it_(' = "a" "yes" "no" ')}${fc('separate')}${t('yes')}${fc('end')}${t(' B')}</w:p>`);
    expect(shown(doc)).toBe('A yes B');
  });
  it('keeps a reference inside an unknown field\'s result once', () => {
    const doc = read(`<w:p>${t('A ')}${fc('begin')}${it_(' QUOTE "x" ')}${fc('separate')}${fc('begin')}${it_(' REF bm \\h ')}${fc('separate')}${t('Ref')}${fc('end')}${fc('end')}${t(' B')}</w:p>`);
    expect(inline(doc).filter((n) => n.type === 'crossRef')).toHaveLength(1);
    expect(shown(doc)).toBe('A Ref B');
  });
  it('keeps the text of a field running across paragraphs', () => {
    const doc = read(`<w:p>${t('A ')}${fc('begin')}${it_(' AUTHOR ')}${fc('separate')}${t('one')}</w:p><w:p>${t('two')}${fc('end')}${t(' B')}</w:p>`);
    expect(shown(doc)).toBe('A onetwo B');
  });
  it('makes a HYPERLINK field a link', () => {
    const doc = read(`<w:p>${complex('HYPERLINK "https://example.org" \\l "part"', 'click')}</w:p>`);
    const run = inline(doc).find((n) => n.text === 'click');
    expect(run.marks).toContainEqual(expect.objectContaining({ type: 'link', attrs: expect.objectContaining({ href: 'https://example.org#part' }) }));
    // A line break and a field in its result are in the link, text behind it is not.
    const mixed = inline(read(`<w:p>${fc('begin')}${it_(' HYPERLINK "https://example.org" ')}${fc('separate')}${t('one')}<w:r><w:br/></w:r>${complex('AUTHOR', 'Jane')}${fc('end')}${t(' B')}</w:p>`));
    expect(mixed.map((n) => !!n.marks?.some((m: N) => m.type === 'link'))).toEqual([true, true, true, false]);
  });
  it('keeps a recorded insertion on the field through DOCX', async () => {
    const doc = read(`<w:p>${t('A ')}<w:ins w:id="1" w:author="Ann" w:date="2020-01-01T00:00:00Z">${complex('DOCPROPERTY Company', 'Jane')}</w:ins></w:p>`);
    const marked = (d: N) => fieldsOf(d)[0]?.marks?.find((m: N) => m.type === 'insertion')?.attrs?.author;
    expect(marked(doc)).toBe('Ann');
    expect(marked(importDocx(await buildDocx(doc)).content)).toBe('Ann');
  });
});

// A field in a cell, a note and a header goes back to its own format the same way.
describe.each([
  ['DOCX', { format: 'docx', code: 'DOCPROPERTY Company', text: 'Jane' }, async (d: N, hf?: N) => importDocx(await buildDocx(d, undefined, 'portrait', hf))],
  ['ODT', { format: 'odf', code: '<text:author-name>Jane</text:author-name>', text: 'Jane' }, async (d: N, hf?: N) => importOdt(await buildOdt(d, undefined, 'portrait', hf))],
] as const)('a foreign field through %s', (_name, attrs, roundTrip) => {
  const field = { type: 'foreignField', attrs };
  const p = (...content: N[]) => ({ type: 'paragraph', content });
  it('keeps its place in a table cell, a footnote and a header', async () => {
    const doc = { type: 'doc', content: [
      p({ type: 'text', text: 'See' }, { type: 'noteRef', attrs: { id: 'f1', kind: 'footnote', text: '1' } }),
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(field)] }] }] },
      { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'f1', kind: 'footnote', label: null, text: '1' }, content: [field] }] },
    ] };
    const back = await roundTrip(doc, { ...EMPTY_HF_SET, pageCount: 1, header: { type: 'doc', content: [p(field)] } });
    expect(fieldsOf(back.content).map((f) => f.attrs)).toEqual([attrs, attrs]);
    expect(fieldsOf(back.header).map((f) => f.attrs)).toEqual([attrs]);
  });
});

// A locked field keeps its result through updates: Word's w:fldLock, ODF's text:fixed.
describe('a locked field', () => {
  const lockedBegin = r('<w:fldChar w:fldCharType="begin" w:fldLock="true"/>');
  const p = (...c: N[]) => ({ type: 'doc', content: [{ type: 'paragraph', content: c }] });

  it('keeps its lock and result through both formats', async () => {
    const fromDocx = importDocx(docxOf(`<w:p>${lockedBegin}${it_(' TITLE ')}${fc('separate')}${t('Old title')}${fc('end')}</w:p>`)).content as N;
    const fromOdt = importOdt(odtOf('<text:p><text:title text:fixed="true">Old title</text:title></text:p>')).content as N;
    const ref = { type: 'crossRef', attrs: { name: 'gone', format: 'text', kind: 'bookmark', text: 'Kept', locked: true } };
    for (const doc of [fromDocx, fromOdt, p(ref)]) {
      const field = inline(doc).find((n) => n.type === 'docInfoField' || n.type === 'crossRef');
      expect(field.attrs.locked).toBe(true);
      const xml = strFromU8(unzipSync(await buildDocx(doc))['word/document.xml']);
      expect(xml).toContain('w:fldLock="true"');
      expect(xml).not.toContain('');
      // ODF has no lock for a reference (text:fixed is the document fields' only).
      const backs = [importDocx(await buildDocx(doc)).content, ...(field.type === 'crossRef' ? [] : [importOdt(await buildOdt(doc)).content])];
      for (const back of backs) {
        expect(inline(back).find((n) => n.type === field.type)?.attrs).toMatchObject({ locked: true, text: field.attrs.text });
      }
    }
  });

  it('writes a fixed date as a locked DATE field', async () => {
    const date = { type: 'dateTimeField', attrs: { kind: 'date', format: 'iso', fixed: true, value: '2024-03-05T10:00:00' } };
    const xml = strFromU8(unzipSync(await buildDocx(p(date)))['word/document.xml']);
    expect(xml).toMatch(/w:fldLock="true"[^>]*w:instr="[^"]*DATE/);
    expect(shown(importDocx(await buildDocx(p(date))).content)).toBe(shown(importOdt(await buildOdt(p(date))).content) || shown(importDocx(await buildDocx(p(date))).content));
  });

  it('shows codes in braces and locks from the editor', () => {
    const editor = new Editor({ extensions, content: p({ type: 'text', text: 'A ' }, { type: 'pageNumber' }, { type: 'docInfoField', attrs: { kind: 'author', text: 'Ann' } }) });
    editor.commands.toggleFieldCodes();
    expect(Array.from(editor.view.dom.querySelectorAll('.pm-field-code')).map((e) => e.textContent)).toEqual(['{ PAGE }', '{ AUTHOR }']);
    editor.commands.toggleFieldCodes();
    expect(editor.view.dom.querySelector('.pm-field-code')).toBeNull();
    let pos = -1;
    editor.state.doc.descendants((n, at) => { if (n.type.name === 'docInfoField') pos = at; });
    expect(editor.commands.toggleFieldLock(pos)).toBe(true);
    expect(editor.state.doc.nodeAt(pos)?.attrs.locked).toBe(true);
    editor.destroy();
  });
});

// Every document field follows File ▸ Properties at once and on F9, a locked one keeps what
// it showed, and both files carry the value as it stands when saved.
describe('document fields follow the properties', () => {
  const kinds = ['title', 'author', 'subject', 'keywords', 'description', 'fileName'] as const;
  const field = (kind: string, extra: Record<string, unknown> = {}) => ({ type: 'docInfoField', attrs: { kind, text: 'old', ...extra } });
  const content = { type: 'doc', content: [{ type: 'paragraph', content: [
    ...kinds.map((k) => field(k)), field('title', { locked: true }), field('fileName', { display: 'name' })] }] };
  const shown = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('[data-docinfo-field]'), (s) => s.textContent);
  const info = (n: number) => Object.fromEntries(kinds.map((k) => [k, k === 'fileName' ? `Datei ${n} & <x>.odt` : `${k} ${n} & <x>`])) as never;

  it('shows each value, keeps a locked one, and saves what it shows', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const editor = new Editor({ element: el, extensions, content });
    for (const n of [1, 2]) {
      setDocInfo(info(n), editor);
      editor.commands.updateFields();
      await new Promise((r) => setTimeout(r, 0));
      const want = [...kinds.map((k) => (info(n) as Record<string, string>)[k]), 'old', `Datei ${n} & <x>`];
      expect(shown(el), `round ${n}`).toEqual(want);
      for (const [build, read] of [[buildDocx, importDocx], [buildOdt, importOdt]] as const) {
        const back = (read as (b: Uint8Array) => { content: any })(await (build as any)(editor.getJSON()));
        const texts: string[] = [];
        (function walk(x: any) { if (x.type === 'docInfoField') texts.push(x.attrs.locked ? 'locked' : x.attrs.text); x.content?.forEach(walk); })(back.content);
        expect(texts, `${build.name} round ${n}`).toEqual([...want.slice(0, kinds.length), 'locked', want.at(-1)]);
      }
    }
    editor.destroy();
  });
});
