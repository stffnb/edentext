// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// User variables and conditional text: read from both formats into the editor's own
// fields where their condition is understood, written to both, and shown live.
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { Editor } from '@tiptap/core';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { extensions } from '../../src/lib/editor/extensions';
import { setMergeColumns } from '../../src/lib/editor/extensions/mergeField';
import { setVariables } from '../../src/lib/editor/extensions/userFields';
import { EMPTY_DOC_PROPERTIES, cleanVariables, VARIABLE_DESCRIPTION_MAX, type DocProperties } from '../../src/lib/storage/docProperties';
import { evalCondition, formatCondition, parseCondition } from '../../src/lib/utils/fieldCondition';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx, validateOdt } from '../schemaValidate';

type N = any;

const NSO = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"'
  + ' xmlns:ooow="http://openoffice.org/2004/writer"';
const odtOf = (body: string) => zipSync({
  mimetype: strToU8('application/vnd.oasis.opendocument.text'),
  'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${NSO}><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
});
const r = (x: string) => `<w:r>${x}</w:r>`;
const fc = (type: string) => r(`<w:fldChar w:fldCharType="${type}"/>`);
const instr = (s: string) => r(`<w:instrText xml:space="preserve">${s.replace(/"/g, '&quot;')}</w:instrText>`);
const t = (s: string) => r(`<w:t xml:space="preserve">${s}</w:t>`);
const field = (parts: string, result: string) => fc('begin') + parts + fc('separate') + (result ? t(result) : '') + fc('end');
const docvar = (name: string, value: string) => field(instr(` DOCVARIABLE ${name} `), value);

function inline(node: N, out: N[] = []): N[] {
  if (node?.type && !node.content && node.type !== 'paragraph') out.push(node);
  for (const c of node?.content ?? []) inline(c, out);
  return out;
}
const userFields = (doc: N) => inline(doc).filter((n) => n.type === 'variableField' || n.type === 'conditionalText')
  .map((n) => ({ type: n.type, ...n.attrs }));
const exportArgs = (props: DocProperties) => [undefined, 'portrait', undefined, null, 'A4', undefined, undefined, undefined, false, undefined, props] as const;
const roundTrip = async (doc: N, props: DocProperties) => {
  const viaOdt = importOdt(await buildOdt(doc, ...exportArgs(props)));
  const viaDocx = importDocx(await buildDocx(doc, ...exportArgs(props)));
  return { viaOdt, viaDocx };
};

describe('conditions', () => {
  const vars = new Map([['a', 'x'], ['n', '5'], ['ten', '10']]);
  it.each([
    ['a == "x"', true], ['a != "x"', false], ['n > 3', true], ['n >= 5', true], ['ten > 9', true], ['n < 3', false],
    ['a == "x" and n > 3', true], ['a == "y" or n < 9', true], ['not (a == "y")', true],
    ['ooow:a == "x" AND n > 3', true], ['a EQ "x" && n NEQ 4', true], ['!(a == "x") || n == 5', true],
    ['missing == "x"', null],
  ])('%s holds: %s', (src, held) => {
    const c = parseCondition(src);
    expect(c).not.toBeNull();
    expect(evalCondition(c!, vars)).toBe(held);
    // Every spelling written out reads back as the same condition.
    expect(parseCondition(formatCondition(c!))).toEqual(c);
    expect(parseCondition(formatCondition(c!, 'odf'))).toEqual(c);
  });
  it.each(['a ==', 'a + 1 == 2', '"x"', '(a == "x"'])('%s is no condition', (src) => expect(parseCondition(src)).toBeNull());
});

const ODT_BODY = '<text:user-field-decls><text:user-field-decl office:value-type="string" office:string-value="Smith" text:name="client"/>'
  + '<text:user-field-decl office:value-type="float" office:value="3" text:name="count"/></text:user-field-decls>'
  + '<text:p>Dear <text:user-field-get text:name="client">Smith</text:user-field-get>, '
  + '<text:conditional-text text:condition="ooow:client == &quot;Smith&quot; AND count &gt; 2" text:string-value-if-true="welcome back" text:string-value-if-false="hello" text:current-value="true">welcome back</text:conditional-text>'
  + ' <text:conditional-text text:condition="ooow:page &gt; 1" text:string-value-if-true="a" text:string-value-if-false="b" text:current-value="true">a</text:conditional-text></text:p>';

const EXPECTED = [
  { type: 'variableField', name: 'client', text: 'Smith' },
  { type: 'conditionalText', condition: 'client == "Smith" and count > 2', then: 'welcome back', else: 'hello', text: 'welcome back' },
];

describe('ODF user fields and conditional text', () => {
  it('read as the editor\'s fields with the variables as document properties; a condition on anything else stays foreign', () => {
    const res = importOdt(odtOf(ODT_BODY));
    expect(userFields(res.content)).toEqual(EXPECTED);
    expect(res.props.variables).toEqual([{ name: 'client', value: 'Smith' }, { name: 'count', value: '3' }]);
    expect(inline(res.content).filter((n) => n.type === 'foreignField')).toHaveLength(1);
  });

  it('survive both formats, and the files carry the current values', async () => {
    const res = importOdt(odtOf(ODT_BODY));
    const { viaOdt, viaDocx } = await roundTrip(res.content, res.props);
    for (const back of [viaOdt, viaDocx]) {
      expect(userFields(back.content)).toEqual(EXPECTED);
      expect(back.props.variables).toEqual(res.props.variables);
    }
    // A changed value: every field's result follows it, in both files.
    const props = { ...EMPTY_DOC_PROPERTIES, variables: [{ name: 'client', value: 'Jones' }, { name: 'count', value: '3' }] };
    const again = await roundTrip(res.content, props);
    for (const back of [again.viaOdt, again.viaDocx]) {
      expect(userFields(back.content).map((f) => f.text)).toEqual(['Jones', 'hello']);
    }
  });

  // The nested field makes the DOCX one a complex field whose result run alone is formatted.
  it.each(['variableField', 'conditionalText'])('%s keeps its formatting in both formats', async (type) => {
    const marks = [{ type: 'bold' }, { type: 'textStyle', attrs: { color: '#C00000', fontSize: '18pt' } }];
    const attrs = type === 'variableField' ? { name: 'client', text: 'Smith' } : { condition: 'client == "Smith"', then: 'ja', else: 'nein', text: 'ja' };
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a ' }, { type, attrs, marks }, { type: 'text', text: ' b' }] }] };
    const { viaOdt, viaDocx } = await roundTrip(doc, { ...EMPTY_DOC_PROPERTIES, variables: [{ name: 'client', value: 'Smith' }] });
    for (const back of [viaOdt, viaDocx]) {
      const all = inline(back.content);
      expect(all.map((n) => n.marks?.map((m: N) => m.type).sort())).toEqual([undefined, ['bold', 'textStyle'], undefined]);
      expect(all[1].marks.find((m: N) => m.type === 'textStyle').attrs).toMatchObject({ color: '#C00000', fontSize: '18pt' });
    }
  });

  it('declares a variable no field reads', async () => {
    const props = { ...EMPTY_DOC_PROPERTIES, variables: [{ name: 'unused', value: 'v' }] };
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] };
    const { viaOdt, viaDocx } = await roundTrip(doc, props);
    expect(viaOdt.props.variables).toEqual(props.variables);
    expect(viaDocx.props.variables).toEqual(props.variables);
  });
});

describe('a paragraph a condition hides', () => {
  const decl = '<text:user-field-decls><text:user-field-decl office:value-type="string" office:string-value="Smith" text:name="client"/></text:user-field-decls>';
  const para = (cond: string) => `<text:p><text:hidden-paragraph text:condition="${cond}" text:is-hidden="true"/>Only for others</text:p>`;
  const hides = (doc: N) => inline(doc).filter((n) => n.type === 'hiddenParagraph').map((n) => n.attrs.condition);

  it('reads as the editor\'s own over user fields, survives ODF and is dropped by DOCX', async () => {
    const res = importOdt(odtOf(decl + para('ooow:client == &quot;Smith&quot;')));
    expect(hides(res.content)).toEqual(['client == "Smith"']);
    // Hidden live, not by its runs.
    expect(JSON.stringify(res.content)).not.toContain('"hidden"');
    const { viaOdt, viaDocx } = await roundTrip(res.content, res.props);
    expect(hides(viaOdt.content)).toEqual(['client == "Smith"']);
    expect(hides(viaDocx.content)).toEqual([]);
    expect(inline(viaDocx.content).map((n) => n.text ?? '').join('')).toBe('Only for others');
  });

  it('over an undeclared variable: declared empty on save, shown the same and kept editable', async () => {
    const doc = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'hiddenParagraph', attrs: { condition: 'n > 2' } }, { type: 'text', text: 'p' }] },
      { type: 'paragraph', content: [{ type: 'conditionalText', attrs: { condition: 'n == "" and page > 1', then: 'ja', else: 'nein', text: '' } }] },
    ] };
    const files = unzipSync(await buildOdt(doc, ...exportArgs(EMPTY_DOC_PROPERTIES)));
    const content = strFromU8(files['content.xml']);
    expect(content).toContain('<text:user-field-decl office:value-type="string" office:string-value="" text:name="n"/>');
    // LibreOffice's own names are never declared.
    expect(content).not.toMatch(/text:name="page"/);
    const viaOdt = importOdt(await buildOdt(doc, ...exportArgs(EMPTY_DOC_PROPERTIES)));
    expect(hides(viaOdt.content)).toEqual(['n > 2']);
    expect(viaOdt.props.variables).toEqual([{ name: 'n', value: '' }]);
  });

  it('over anything else stays the file\'s own field', () => {
    expect(hides(importOdt(odtOf(para('ooow:page &gt; 1'))).content)).toEqual([]);
  });

  it('hides its paragraph in the editor while the condition holds', () => {
    const editor = new Editor({ extensions, content: '<p>one</p><p>two</p>' });
    setVariables([{ name: 'client', value: 'Smith' }], editor);
    editor.commands.setTextSelection(7);
    expect(editor.commands.setHiddenParagraph('client == "Smith"')).toBe(true);
    const hidden = () => [...editor.view.dom.querySelectorAll('p')].map((p) => p.classList.contains('pm-hidden-block'));
    expect(hidden()).toEqual([false, true]);
    setVariables([{ name: 'client', value: 'Jones' }], editor);
    expect(hidden()).toEqual([false, false]);
    editor.commands.setHiddenParagraph(null);
    expect(editor.getJSON().content?.[1].content?.some((n) => n.type === 'hiddenParagraph')).toBe(false);
    setVariables([], editor);
    editor.destroy();
  });
});

describe('DOCX document variables and IF fields', () => {
  const settings = '<w:docVars><w:docVar w:name="client" w:val="Smith"/><w:docVar w:name="count" w:val="3"/></w:docVars>';
  const ifOne = field(instr(' IF ') + docvar('client', 'Smith') + instr(' = "Smith" "welcome back" "hello" '), 'welcome back');
  const ifAnd = field(instr(' IF ') + field(instr(' = AND(') + field(instr(' COMPARE ') + docvar('client', 'Smith') + instr(' = "Smith" '), '1')
    + instr(', ') + field(instr(' COMPARE ') + docvar('count', '3') + instr(' > 2 '), '1') + instr(') '), '1') + instr(' = 1 "yes" "no" '), 'yes');
  const loIf = field(instr(' IF client == "Smith" "T" "F" '), 'T');

  it('read DOCVARIABLE, a nested IF and LibreOffice\'s own IF as the editor\'s fields', () => {
    const res = importDocx(docxOf(`<w:p>${docvar('client', 'Smith')}${t(' ')}${ifOne}${t(' ')}${ifAnd}${t(' ')}${loIf}</w:p>`, { settings }));
    expect(userFields(res.content)).toEqual([
      { type: 'variableField', name: 'client', text: 'Smith' },
      { type: 'conditionalText', condition: 'client == "Smith"', then: 'welcome back', else: 'hello', text: 'welcome back' },
      { type: 'conditionalText', condition: 'client == "Smith" and count > 2', then: 'yes', else: 'no', text: 'yes' },
      { type: 'conditionalText', condition: 'client == "Smith"', then: 'T', else: 'F', text: 'T' },
    ]);
    expect(res.props.variables).toEqual([{ name: 'client', value: 'Smith' }, { name: 'count', value: '3' }]);
  });

  it('survive both formats', async () => {
    const res = importDocx(docxOf(`<w:p>${docvar('client', 'Smith')}${t(' ')}${ifOne}${t(' ')}${ifAnd}</w:p>`, { settings }));
    const { viaOdt, viaDocx } = await roundTrip(res.content, res.props);
    for (const back of [viaOdt, viaDocx]) {
      expect(userFields(back.content)).toEqual(userFields(res.content));
      expect(back.props.variables).toEqual(res.props.variables);
    }
  });

  // A field is drawn as its result is: the marker runs say nothing of it, here in green.
  const bookmark = '<w:bookmarkStart w:id="1" w:name="here"/><w:r><w:t>there</w:t></w:r><w:bookmarkEnd w:id="1"/>';
  it.each([
    ['dateTimeField', ' DATE \\@ "dd.MM.yyyy" ', '24.12.2026'],
    ['crossRef', ' REF here \\h ', 'there'],
    ['crossRef', ' PAGEREF here \\h ', '1'],
    ['sequenceField', ' SEQ Figure \\* ARABIC ', '1'],
    ['pageNumber', ' PAGE ', '1'],
    ['pageCount', ' NUMPAGES ', '1'],
    ['variableField', ' DOCVARIABLE client ', 'Smith'],
  ])('reads a %s (%s) in the formatting of its result', (type, code, result) => {
    const plain = '<w:rPr><w:color w:val="00B050"/></w:rPr>', own = '<w:rPr><w:b/><w:color w:val="C00000"/></w:rPr>';
    const xml = field(instr(code), '').replaceAll('<w:r>', `<w:r>${plain}`)
      .replace(/(fldCharType="separate"\/><\/w:r>)/, `$1<w:r>${own}<w:t>${result}</w:t></w:r>`);
    const all = inline(importDocx(docxOf(`<w:p>${bookmark}</w:p><w:p>${t('a ')}${xml}${t(' b')}</w:p>`, { settings })).content).slice(1);
    expect(all.map((n) => n.type)).toEqual(['text', type, 'text']);
    expect(all.map((n) => (n.marks ?? []).map((m: N) => m.attrs?.color ?? m.type).sort())).toEqual([[], ['#C00000', 'bold'], []]);
  });

  it('keep their formatting without a value, in text, a note and a box', async () => {
    const marks = [{ type: 'bold' }, { type: 'textStyle', attrs: { color: '#C00000' } }];
    const fields = () => [
      { type: 'variableField', attrs: { name: 'client', text: '' }, marks },
      { type: 'conditionalText', attrs: { condition: 'client == "x"', then: 'yes', else: '', text: '' }, marks },
      { type: 'text', text: 'after' },
    ];
    const doc = { type: 'doc', content: [
      { type: 'paragraph', content: [...fields(), { type: 'noteRef', attrs: { id: 'n', kind: 'footnote', text: '1' } }] },
      { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 280, height: 96 }, content: [{ type: 'paragraph', content: fields() }] }] },
      { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n', kind: 'footnote', text: '1' }, content: fields() }] },
    ] };
    const props = { ...EMPTY_DOC_PROPERTIES, variables: [{ name: 'client', value: '' }] };
    const looks = (d: N) => inline(d).filter((n) => /Field|conditional/.test(n.type))
      .map((n) => [n.type, n.attrs.then ?? '', n.marks?.map((m: N) => m.attrs?.color ?? m.type)]);
    const { viaOdt, viaDocx } = await roundTrip(doc, props);
    const kept = ['bold', '#C00000'], three = [['variableField', '', kept], ['conditionalText', 'yes', kept]];
    for (const back of [viaOdt, viaDocx]) expect(looks(back.content)).toEqual([...three, ...three, ...three]);
    if (hasXmllint) expect(validateDocx(unzipSync(await buildDocx(doc, ...exportArgs(props)))).join('\n\n')).toBe('');
  });

  it.skipIf(!hasXmllint)('writes schema-valid parts in both formats', async () => {
    const res = importOdt(odtOf(ODT_BODY));
    expect(validateOdt(unzipSync(await buildOdt(res.content as N, ...exportArgs(res.props)))).join('\n\n')).toBe('');
    const docx = unzipSync(await buildDocx(res.content as N, ...exportArgs(res.props)));
    expect(validateDocx(docx).join('\n\n')).toBe('');
    expect(strFromU8(docx['word/settings.xml'])).toContain('<w:docVar w:name="client" w:val="Smith"/>');
  });
});

describe('conditions over merge fields', () => {
  const conds = (doc: N) => inline(doc).filter((n) => n.type === 'conditionalText').map((n) => [n.attrs.condition, n.attrs.then, n.attrs.else]);
  const merge = (name: string, value: string) => field(instr(` MERGEFIELD ${name} `), value);

  it('read Word\'s IF over a MERGEFIELD, those in its texts too, and leave one whose text holds any other field as its result', () => {
    const one = field(instr(' IF ') + merge('Anrede', 'Herr') + instr(' = "Herr" "Sehr geehrter" "Sehr geehrte" '), 'Sehr geehrter');
    const spaced = field(instr(' IF ') + merge('"First Name" \\* MERGEFORMAT', 'Ida') + instr(' &lt;&gt; "" "a" "b" '), 'a');
    const nested = field(instr(' IF ') + merge('Anrede', 'Herr') + instr(' = "Herr" "Herr ') + merge('Name', 'Max') + instr('" "Hallo" '), 'Herr Max');
    const bare = field(instr(' IF ') + merge('Anrede', 'Herr') + instr(' = "Herr" ') + merge('"First Name" \\* MERGEFORMAT', 'Max') + instr(' "x" '), 'Max');
    const own = field(instr(' IF ') + merge('Anrede', 'Herr') + instr(' = "Herr" "Herr ') + merge('Name \\b "von "', 'von Max') + instr('" "Hallo" '), 'Herr von Max');
    const doc = importDocx(docxOf(`<w:p>${one}${t(' ')}${spaced}${t(' ')}${nested}${t(' ')}${bare}${t(' ')}${own}</w:p>`)).content;
    expect(conds(doc)).toEqual([['«Anrede» == "Herr"', 'Sehr geehrter', 'Sehr geehrte'], ['«First Name» != ""', 'a', 'b'],
      ['«Anrede» == "Herr"', 'Herr «Name»', 'Hallo'], ['«Anrede» == "Herr"', '«First Name»', 'x']]);
    // LibreOffice's own spelling, where a text is one column of the condition's table.
    const lo = field(instr(' IF Adr.T.Anrede == "Herr" "Adr.T.Name" "www.example.com" '), '');
    expect(conds(importDocx(docxOf(`<w:p>${lo}</w:p>`)).content)).toEqual([['«Anrede» == "Herr"', '«Name»', 'www.example.com']]);
    expect(inline(doc).map((n) => n.text ?? '').join('')).toContain('Herr von Max');
  });

  it.each([
    ['«Title» != ""', 'Dear «Title» «First Name»', 'Dear Sir or Madam', ['Title', 'First Name']],
    ['«Title» != ""', '«Title»', '', ['Title']],
    ['«Title» != ""', '«Hello» a.b.c', '"To" «Title», "you"', ['Title']],
    ['«Title» != ""', '"quoted"', '«Title»', null],
    ['client == "x"', 'a \\ {«e"mail»}', '{ b', ['e"mail']],
  ])('keep the columns their texts name through both formats: %s ? %s : %s', async (condition, then, otherwise, columns) => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'mergeField', attrs: { name: 'Ort', database: 'Adr', table: 'T1' } },
      { type: 'conditionalText', attrs: { condition, then, else: otherwise, columns, text: '' } }] }] };
    const { viaOdt, viaDocx } = await roundTrip(doc, EMPTY_DOC_PROPERTIES);
    for (const back of [viaOdt, viaDocx]) {
      expect(conds(back.content)).toEqual([[condition, then, otherwise]]);
      expect(userFields(back.content)[0].columns ?? null).toEqual(columns);
    }
    if (!hasXmllint) return;
    expect(validateDocx(unzipSync(await buildDocx(doc as N, ...exportArgs(EMPTY_DOC_PROPERTIES)))).join('\n')).toBe('');
    expect(validateOdt(unzipSync(await buildOdt(doc as N, ...exportArgs(EMPTY_DOC_PROPERTIES)))).join('\n')).toBe('');
  });

  it('take a typed «Name» for a column only where it is one', () => {
    const editor = new Editor({ extensions, content: '<p>x</p>' });
    const columns = (condition: string, then: string) => {
      editor.commands.insertConditionalText({ condition, then, else: '' });
      return userFields(editor.getJSON()).at(-1)!.columns;
    };
    expect(columns('client == "x"', '«Guten Tag»')).toBeNull();
    expect(columns('«Title» != ""', '«title» « Name » «Name»')).toEqual(['Title', 'Name']);
    setMergeColumns(['Title', 'Name']);
    expect(columns('client == "x"', '«Guten Tag» «name»')).toEqual(['Name']);
    setMergeColumns([]);
    editor.destroy();
  });

  it('read LibreOffice\'s database.table.column and write it back as it came', async () => {
    const xml = (c: string) => `<text:conditional-text text:condition="ooow:${c}" text:string-value-if-true="a" text:string-value-if-false="b">a</text:conditional-text>`;
    const doc = importOdt(odtOf(`<text:p>${xml('Adr.Sheet1.Anrede == &quot;Herr&quot;')}${xml('[Adr.Sheet1.First Name] == &quot;Ida&quot;')}</text:p>`)).content;
    const want = [['«Anrede» == "Herr"', 'a', 'b'], ['«First Name» == "Ida"', 'a', 'b']];
    expect(conds(doc)).toEqual(want);
    const { viaOdt, viaDocx } = await roundTrip(doc, EMPTY_DOC_PROPERTIES);
    for (const back of [viaOdt, viaDocx]) {
      expect(conds(back.content)).toEqual(want);
      expect(back.props.variables ?? []).toEqual([]);
    }
    expect(inline(viaOdt.content).map((n) => n.attrs?.source)).toEqual(['Adr.Sheet1', 'Adr.Sheet1']);
    // Without a table of its own it takes that of the document's merge fields.
    const own = (n: N) => ({ ...n, attrs: { ...n.attrs, source: null } });
    const free = { type: 'doc', content: [{ type: 'paragraph', content: [...inline(doc).map(own), { type: 'mergeField', attrs: { name: 'Ort', database: 'Kunden', table: 'T1' } }] }] };
    const again = importOdt(await buildOdt(free, ...exportArgs(EMPTY_DOC_PROPERTIES)));
    expect(inline(again.content).map((n) => n.attrs?.source).slice(0, 2)).toEqual(['Kunden.T1', 'Kunden.T1']);
    if (hasXmllint) {
      expect(validateDocx(unzipSync(await buildDocx(doc as N, ...exportArgs(EMPTY_DOC_PROPERTIES)))).join('\n')).toBe('');
      expect(validateOdt(unzipSync(await buildOdt(doc as N, ...exportArgs(EMPTY_DOC_PROPERTIES)))).join('\n')).toBe('');
    }
  });
});

describe('in the editor', () => {
  it('a field shows the variable\'s current value and conditional text follows it', () => {
    const editor = new Editor({ extensions, content: '<p>x</p>' });
    setVariables([{ name: 'client', value: 'Smith' }]);
    editor.commands.setTextSelection(2);
    editor.commands.insertVariableField('client');
    expect(editor.commands.insertConditionalText({ condition: 'client == "Smith"', then: 'yes', else: 'no' })).toBe(true);
    expect(editor.commands.insertConditionalText({ condition: 'client ==', then: 'yes', else: 'no' })).toBe(false);
    expect(editor.getText()).toBe('xSmithyes');
    setVariables([{ name: 'client', value: 'Jones' }]);
    expect(editor.getText()).toBe('xJonesno');
    setVariables([]);
    editor.destroy();
  });
});

describe('variable descriptions', () => {
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'variableField', attrs: { name: 'client', text: '' } }] }] };
  const props = { ...EMPTY_DOC_PROPERTIES, variables: [
    { name: 'client', value: 'Smith', description: 'Who the "contract" is <with> & for' }, { name: 'count', value: '3', description: 'ఎన్ని' }, { name: 'plain', value: 'v' },
  ] };

  it('keep through ODT and DOCX, the variables as they were', async () => {
    const { viaOdt, viaDocx } = await roundTrip(doc, props);
    expect(viaOdt.props.variables).toEqual(props.variables);
    expect(viaDocx.props.variables).toEqual(props.variables);
    // Saved again, one part and no leftover of a removed description.
    const again = unzipSync(await buildDocx(viaDocx.content as N, ...exportArgs({ ...props, variables: [{ name: 'plain', value: 'v' }] })));
    expect(Object.keys(again).filter((p) => p.startsWith('customXml/'))).toEqual([]);
  });

  it.runIf(hasXmllint)('leave both files valid', async () => {
    expect(validateDocx(unzipSync(await buildDocx(doc as N, ...exportArgs(props))))).toEqual([]);
    expect(validateOdt(unzipSync(await buildOdt(doc as N, ...exportArgs(props))))).toEqual([]);
  });

  it('are one bounded line of text, whatever a file holds', () => {
    const [a, b, c] = cleanVariables([{ name: 'a', value: '', description: ' x\n\u0000y\t z ' }, { name: 'b', value: '', description: '😀'.repeat(5000) }, { name: 'c', value: '', description: { x: 1 } }]);
    expect(a.description).toBe('x y z');
    expect(Array.from(b.description!)).toHaveLength(VARIABLE_DESCRIPTION_MAX);
    expect(b.description).toMatch(/^😀+$/u);
    expect(c).toEqual({ name: 'c', value: '' });
  });
});
