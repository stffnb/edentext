// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The paragraph mark's own run formatting beside text (`markRun`): read from w:pPr/w:rPr,
// written back there, kept through edits, and the size of a line holding only the mark.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { EMPTY_HF_SET } from '../../src/lib/storage/headerFooter';
import { docxOf, firstBlock } from '../docxFixture';
import { hasXmllint, validateDocx, validateOdt } from '../schemaValidate';

type N = any;

const MARGINS = { top: 2, bottom: 2, left: 2, right: 2 };
// A paragraph of `text` at `run` half-points ending in a line break, its mark at `mark`.
const marked = (mark: string, run: number, tail = '<w:r><w:br/></w:r>') =>
  `<w:p><w:pPr><w:rPr>${mark}</w:rPr></w:pPr><w:r><w:rPr><w:sz w:val="${run}"/></w:rPr><w:t>Text</w:t></w:r>${tail}</w:p>`
  + '<w:p><w:r><w:t>Next</w:t></w:r></w:p>';
const markRPr = (xml: string) => /<w:p>(?:(?!<\/w:p>).)*?<w:pPr>(?:(?!<\/w:pPr>).)*?(<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)/.exec(xml)?.[1] ?? '';
// Out and back in, in the file's own styles (10pt text where no style says otherwise).
const open = (body: string) => importDocx(docxOf(body));
const save = (doc: N, styles: N, hf?: N) => buildDocx(doc, MARGINS, 'portrait', hf, null, 'A4', styles);
const docXml = async (doc: N, styles: N) => strFromU8(unzipSync(await save(doc, styles))['word/document.xml']);
const ts = (marks: N[] | null | undefined) => marks?.find((m) => m.type === 'textStyle')?.attrs ?? {};

describe('a paragraph mark of its own beside text', () => {
  it.each([
    ['a big mark under small text', '<w:sz w:val="72"/>', 20, '36pt'],
    ['a small mark under big text', '<w:sz w:val="24"/>', 72, '12pt'],
  ])('keeps %s through DOCX', async (_name, mark, run, size) => {
    const res = open(marked(mark, run));
    const doc = res.content as N;
    expect(ts(doc.content[0].attrs.markRun).fontSize ?? doc.content[0].attrs.fontSize).toBe(size);
    const xml = await docXml(doc, res.styles);
    expect(markRPr(xml)).toContain(`<w:sz w:val="${parseFloat(size) * 2}"/>`);
    expect(markRPr(xml)).not.toContain(`<w:sz w:val="${run}"/>`);
    const back = importDocx(await save(doc, res.styles)).content as N;
    expect(back.content[0]).toEqual(doc.content[0]);
    if (hasXmllint) expect(validateDocx(unzipSync(await save(doc, res.styles)))).toEqual([]);
  });

  it('keeps the mark\'s font, weight, slant and colour', async () => {
    const mark = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:b/><w:i/><w:color w:val="FF0000"/><w:sz w:val="40"/>';
    const res = open(marked(mark, 20, ''));
    const p = (res.content as N).content[0];
    const back = importDocx(await save(res.content, res.styles)).content as N;
    expect(back.content[0].attrs.markRun).toEqual(p.attrs.markRun);
    expect(p.attrs.markRun.map((m: N) => m.type).sort()).toEqual(['bold', 'italic', 'textStyle']);
    expect(ts(p.attrs.markRun)).toMatchObject({ color: '#FF0000', fontSize: '20pt' });
    // The mark's font is the block's, which the text does not wear.
    expect(p.attrs.fontFamily).toBe('Arial');
    expect(markRPr(await docXml(res.content, res.styles))).toContain('w:ascii="Arial"');
    // The text is neither bold nor Arial.
    expect((p.content[0].marks ?? []).some((m: N) => m.type === 'bold')).toBe(false);
  });

  it('keeps the mark\'s character style', async () => {
    const styles = '<w:style w:type="character" w:styleId="Big"><w:name w:val="Big"/><w:rPr><w:sz w:val="56"/></w:rPr></w:style>';
    const res = importDocx(docxOf(marked('<w:rStyle w:val="Big"/>', 20), { styles }));
    expect(res.content.content[0].attrs.markRun.find((m: N) => m.type === 'charStyle')?.attrs?.name).toBe('Big');
    expect(markRPr(await docXml(res.content, res.styles))).toContain('<w:rStyle w:val="Big"/>');
  });

  it('adds nothing where the mark is the text\'s, and leaves an empty paragraph to its size', () => {
    expect(firstBlock(marked('<w:sz w:val="20"/>', 20)).attrs?.markRun ?? null).toBeNull();
    const empty = firstBlock('<w:p><w:pPr><w:rPr><w:sz w:val="72"/></w:rPr></w:pPr></w:p>');
    expect(empty.attrs.fontSize).toBe('36pt');
    expect(empty.attrs.markRun ?? null).toBeNull();
  });

  it.each(['DOCX', 'ODT'])('keeps the mark in a table cell, a list item and a header through %s', async (format) => {
    const res0 = open(marked('<w:sz w:val="72"/>', 20));
    const p = (res0.content as N).content[0];
    const cell = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p] }] }] };
    const list = { type: 'bulletList', content: [{ type: 'listItem', content: [p] }] };
    const doc = { type: 'doc', content: [cell, list, { type: 'paragraph' }] };
    const hf = { ...EMPTY_HF_SET, pageCount: 1, header: { type: 'doc', content: [p] } };
    const res: N = format === 'DOCX' ? importDocx(await save(doc, res0.styles, hf))
      : importOdt(await buildOdt(doc as N, MARGINS, 'portrait', hf as N, null, 'A4', res0.styles));
    const size = (b: N) => ts(b?.attrs?.markRun).fontSize;
    expect(size(res.content.content[0].content[0].content[0].content[0])).toBe('36pt');
    expect(size(res.content.content[1].content[0].content[0])).toBe('36pt');
    expect(size(res.header?.content?.[0])).toBe('36pt');
  });

  it('keeps the mark through ODT', async () => {
    const res = open(marked('<w:sz w:val="72"/><w:b/>', 20));
    const p = (res.content as N).content[0];
    const bytes = await buildOdt(res.content as N, MARGINS, 'portrait', undefined, null, 'A4', res.styles);
    if (hasXmllint) expect(validateOdt(unzipSync(bytes))).toEqual([]);
    const back = importOdt(bytes).content as N;
    expect(back.content[0].content.map((n: N) => n.text ?? n.type)).toEqual(['Text', 'hardBreak']);
    expect(back.content[0].attrs.markRun).toEqual(p.attrs.markRun);
  });
});

// Enter: the block below keeps the old mark; the one above gets a new one formatted as the
// text before the cut, or the old mark's where nothing followed. A size set over the whole
// block reaches the mark too; typing leaves it.
describe('editing a paragraph with a mark of its own', () => {
  const run = [{ type: 'textStyle', attrs: { fontSize: '36pt' } }];
  const make = () => new Editor({ extensions, content: { type: 'doc', content: [{ type: 'paragraph', attrs: { markRun: run }, content: [{ type: 'text', text: 'Hello world' }] }] } });

  it('splits in the middle', () => {
    const editor = make();
    editor.commands.setTextSelection(6);
    editor.commands.insertContent('x');
    expect(editor.state.doc.firstChild!.attrs.markRun).toEqual(run);
    editor.commands.setTextSelection(6);
    editor.commands.splitBlock();
    const [a, b] = [editor.state.doc.child(0), editor.state.doc.child(1)];
    expect(a.attrs.markRun).toBeNull();
    expect(b.attrs.markRun).toEqual(run);
    editor.destroy();
  });

  it('splits at the end: the new empty block is the mark\'s size', () => {
    const editor = make();
    editor.commands.setTextSelection(editor.state.doc.firstChild!.nodeSize - 1);
    editor.commands.splitBlock();
    const [a, b] = [editor.state.doc.child(0), editor.state.doc.child(1)];
    expect(a.attrs.markRun).toEqual(run);
    expect(b.attrs.markRun).toBeNull();
    expect(b.attrs.fontSize).toBe('36pt');
    editor.destroy();
  });

  it('sets the mark\'s size with the whole block\'s', () => {
    const editor = make();
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.firstChild!.nodeSize - 1 });
    editor.commands.setBlockFontSize('14pt');
    expect(editor.state.doc.firstChild!.attrs.fontSize).toBe('14pt');
    expect(editor.state.doc.firstChild!.attrs.markRun).toBeNull();
    editor.destroy();
  });
});
