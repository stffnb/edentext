// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The paragraph mark's own run formatting beside text (`markRun`): read from w:pPr/w:rPr,
// written back there, kept through edits, and the size of a line holding only the mark.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Editor } from '@tiptap/core';
import * as Y from 'yjs';
import { deleteCellSelection } from '@tiptap/pm/tables';
import { extensions, zoneExtensions } from '../../src/lib/editor/extensions';
import { insertPageField, placePageNumber } from '../../src/lib/components/toolbar/pageNumber';
import { attachYjsUndo } from '../../src/lib/editor/undoYjs';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { setStyleSheet } from '../../src/lib/styles/sheet.svelte';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { EMPTY_HF_SET } from '../../src/lib/storage/headerFooter';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { docxOf, firstBlock } from '../docxFixture';
import { hasXmllint, validateDocx, validateOdt } from '../schemaValidate';

type N = any;

// jsdom has no ResizeObserver; the text box's view only fits its frame with one.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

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
const ts = (marks: N[] | null | undefined) => marks?.find((m) => (m.type.name ?? m.type) === 'textStyle')?.attrs ?? {};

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

  // A new line after the field is written in its paragraph's mark, before a save and after.
  it.each(['DOCX', 'ODT'])('keeps the mark of a paragraph holding only a field or a control through %s', async (format) => {
    const markRun = [{ type: 'textStyle', attrs: { color: '#C00000' } }, { type: 'italic' }, { type: 'underline' }];
    const only = (atom: N) => ({ type: 'paragraph', attrs: { markRun }, content: [atom] });
    const doc = { type: 'doc', content: [only({ type: 'docInfoField', attrs: { kind: 'title', text: 'T' } }), only({ type: 'pageNumber' }),
      only({ type: 'contentControl', attrs: { kind: 'checkbox', checked: true } }),
      { type: 'bulletList', content: [{ type: 'listItem', content: [only({ type: 'pageNumber' })] }] }, { type: 'paragraph', content: [{ type: 'pageNumber' }] }] };
    const hf = { ...EMPTY_HF_SET, header: { type: 'doc', content: [only({ type: 'pageNumber' })] } };
    const styles = builtinStyleSheet();
    const res: N = format === 'DOCX' ? importDocx(await save(doc, styles, hf)) : importOdt(await buildOdt(doc as N, MARGINS, 'portrait', hf as N, null, 'A4', styles));
    const kids = res.content.content, look = (b: N) => [ts(b.attrs?.markRun).color, ...(b.attrs?.markRun ?? []).map((m: N) => m.type)];
    const want = ['#C00000', 'textStyle', 'italic', 'underline'];
    for (const b of [...kids.slice(0, 3), kids[3].content[0].content[0], res.hfSections[0].header.content[0]]) expect(look(b)).toEqual(want);
    expect(kids[4].attrs?.markRun ?? null).toBeNull();
    const editor = new Editor({ extensions, content: { type: 'doc', content: [kids[0]] } });
    editor.commands.setTextSelection(2);
    editor.commands.splitBlock();
    editor.view.dispatch(editor.state.tr.insertText('new'));
    expect(editor.state.doc.child(1).firstChild!.marks.map((m) => m.type.name)).toEqual(['textStyle', 'italic', 'underline']);
    editor.destroy();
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

  // What only the mark wears, beside text without it or with another; an effect ODF has no
  // word for falls back there as on text.
  it.each(['DOCX', 'ODT'])('keeps a relief, outline or shadow only the mark wears through %s', async (format) => {
    const fx = [{ relief: 'engraved' }, { relief: 'embossed' }, { outline: true }, { shadow: true }, { textShadow: { color: '#2063DF', alpha: 0.7, dxPt: 2, dyPt: 2, blurPt: 4 } }];
    const text = (attrs: N) => ({ type: 'text', text: 'Text', ...(attrs ? { marks: [{ type: 'textStyle', attrs }] } : {}) });
    const doc = { type: 'doc', content: fx.flatMap((attrs) => [null, { relief: 'embossed' }, { relief: 'engraved' }].filter((t) => JSON.stringify(t) !== JSON.stringify(attrs))
      .map((t) => ({ type: 'paragraph', attrs: { markRun: [{ type: 'textStyle', attrs }] }, content: [text(t)] }))) };
    const styles = open('<w:p/>').styles;
    const back = format === 'DOCX' ? importDocx(await save(doc, styles)) : importOdt(await buildOdt(doc as N, MARGINS, 'portrait', undefined, null, 'A4', styles));
    const want = doc.content.map((p) => (format === 'ODT' && 'textShadow' in p.attrs.markRun[0].attrs ? { shadow: true } : p.attrs.markRun[0].attrs));
    expect((back.content as N).content.map((p: N) => ts(p.attrs?.markRun))).toEqual(want);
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

// A line is as high as its text, not as the block's own font: what formats all of a block's text
// sets the block's font too, as a file read back has it, and what takes that off frees it.
describe('a block whose text is formatted takes that font as its own', () => {
  const text = (n: number, marks?: N[]) => ({ type: 'paragraph', content: [{ type: 'text', text: `Paragraph ${n} with text`, ...(marks ? { marks } : {}) }] });
  const heading = { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Heading' }] };
  const fonts = (doc: N): N[] => {
    const out: N[] = [];
    const visit = (n: N) => { if (/^(paragraph|heading)$/.test(n.type)) out.push([n.attrs?.fontSize ?? null, n.attrs?.fontFamily ?? null]); else (n.content ?? []).forEach(visit); };
    visit(doc);
    return out;
  };
  const start = (content: N[] = [heading, text(1), { type: 'bulletList', content: [{ type: 'listItem', content: [text(2)] }] }, text(3)]) => {
    const e = new Editor({ extensions, content: { type: 'doc', content } });
    return { e, at: (part: string) => { let pos = -1; e.state.doc.descendants((n, p) => { if (pos < 0 && n.isText && n.text!.includes(part)) pos = p + n.text!.indexOf(part); }); return pos; } };
  };
  const SMALL = ['10pt', null], PLAIN = [null, null];

  it.each<[string, (s: ReturnType<typeof start>) => void, N[]]>([
    ['everything selected', ({ e }) => { e.chain().selectAll().setFontSize('10pt').setFontFamily('Georgia').run(); }, Array(4).fill(['10pt', 'Georgia'])],
    ['some blocks of several', ({ e, at }) => { e.chain().setTextSelection({ from: at('Paragraph 1'), to: at('2 with') + 11 }).setFontSize('10pt').run(); }, [PLAIN, SMALL, SMALL, PLAIN]],
    ['a block formatted in two goes', ({ e, at }) => { const p = at('Paragraph 1'); e.chain().setTextSelection({ from: p, to: p + 9 }).setFontSize('10pt').run(); e.chain().setTextSelection({ from: p + 9, to: p + 21 }).setFontSize('14pt').run(); }, [PLAIN, SMALL, PLAIN, PLAIN]],
    ['a paste that names its font', ({ e, at }) => { e.chain().setTextSelection(at('text')).insertContentAt(e.state.doc.content.size, '<p><span style="font-size: 10pt; font-family: Georgia">Pasted</span></p>').run(); }, [PLAIN, PLAIN, PLAIN, PLAIN, ['10pt', 'Georgia']]],
  ])('%s', async (_name, edit, want) => {
    const s = start();
    edit(s);
    const json = s.e.getJSON() as N, sheet = builtinStyleSheet();
    expect(fonts(json)).toEqual(want);
    expect(fonts(importDocx(await save(json, sheet)).content)).toEqual(want);
    expect(fonts(importOdt(await buildOdt(json, MARGINS, 'portrait', undefined, null, 'A4', sheet)).content)).toEqual(want);
    while (s.e.can().undo()) s.e.commands.undo();
    expect(fonts(s.e.getJSON())).toEqual([PLAIN, PLAIN, PLAIN, PLAIN]);
    s.e.destroy();
  });

  it('frees the block when its text loses the font, a recorded change rejected too', () => {
    const { e } = start();
    e.chain().selectAll().setFontSize('10pt').setFontFamily('Georgia').run();
    e.chain().selectAll().unsetFontSize().unsetFontFamily().run();
    expect(fonts(e.getJSON())).toEqual([PLAIN, PLAIN, PLAIN, PLAIN]);
    setRecordChanges(true);
    try {
      e.chain().selectAll().setFontSize('10pt').run();
      expect(fonts(e.getJSON())).toEqual([SMALL, SMALL, SMALL, SMALL]);
    } finally { setRecordChanges(false); }
    e.commands.rejectRevisions(true);
    expect(fonts(e.getJSON())).toEqual([PLAIN, PLAIN, PLAIN, PLAIN]);
    e.destroy();
  });
});

// What a block lends its text (font, size, language) is the run's own in a file, so text keeps
// it when Backspace or Delete joins two paragraphs, on screen, in both formats and undone.
describe('text of joined paragraphs keeps its look', () => {
  const G = '<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/>';
  const p = (text: string, r: string) => `<w:p><w:pPr><w:rPr>${r}</w:rPr></w:pPr>${text ? `<w:r><w:rPr>${r}</w:rPr><w:t>${text}</w:t></w:r>` : ''}</w:p>`;
  // Each run as [text, font, size, language], what it leaves out filled from its block.
  const look = (doc: N) => doc.content.map((b: N) => (b.content ?? []).filter((n: N) => n.text).map((n: N) => {
    const own = ts(n.marks), of = (k: string) => own[k] ?? b.attrs?.[k] ?? null;
    return [n.text, of('fontFamily'), parseFloat(of('fontSize') ?? '10'), of('lang')];
  }));
  it.each([
    ['font', G, ''], ['no font', '', G], ['larger', '<w:sz w:val="40"/>', ''], ['smaller', '<w:sz w:val="16"/>', ''],
    ['two sizes', '<w:sz w:val="40"/>', '<w:sz w:val="16"/>'], ['language', '<w:lang w:val="fr-FR"/>', ''],
    ['all of them', `${G}<w:sz w:val="16"/><w:lang w:val="fr-FR"/>`, '<w:sz w:val="40"/>'], ['an empty one above', null, ''],
  ])('%s', async (_name, above, below) => {
    const res = open(p(above === null ? '' : 'Upper', above ?? G) + p('Lower', below));
    setStyleSheet(res.styles);
    const editor = new Editor({ extensions, content: res.content as N });
    const opened = editor.getJSON() as N, start = editor.state.doc.child(0).nodeSize + 1;
    for (const back of [true, false]) {
      editor.commands.setTextSelection(back ? start : start - 2);
      expect(back ? editor.commands.joinBackward() : editor.commands.joinForward()).toBe(true);
      const json = editor.getJSON() as N, joined = look(json);
      expect(joined).toEqual([look(opened).flat()]);
      for (const back of [importDocx(await save(json, res.styles)), importOdt(await buildOdt(json, MARGINS, 'portrait', undefined, null, 'A4', res.styles))]) {
        expect(look(back.content as N)).toEqual(joined);
      }
      editor.commands.undo();
      expect(editor.getJSON()).toEqual(opened);
    }
    editor.destroy();
    setStyleSheet(builtinStyleSheet());
  });
});

// Two blocks joined end in the lower one's mark, the block keeping the upper one's attrs;
// Enter in a list item carries the mark as a paragraph split does.
describe('joining and list splits with a mark of its own', () => {
  const big = [{ type: 'textStyle', attrs: { fontSize: '36pt' } }];
  const small = [{ type: 'textStyle', attrs: { fontSize: '8pt' } }];
  const para = (text: string, attrs: N = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
  const two = (upper: N, lower: N) => new Editor({ extensions, content: { type: 'doc', content: [para('Upper', upper), para('Lower', lower)] } });

  it.each([
    ['Backspace', (e: Editor) => { e.commands.setTextSelection(8); return e.commands.joinBackward(); }],
    ['Delete', (e: Editor) => { e.commands.setTextSelection(6); return e.commands.joinForward(); }],
    ['a selection across both', (e: Editor) => { e.commands.setTextSelection({ from: 4, to: 10 }); return e.commands.deleteSelection(); }],
  ])('%s keeps the lower mark', (_name, join) => {
    const editor = two({ markRun: big, textAlign: 'center' }, { markRun: small });
    expect(join(editor)).toBe(true);
    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.state.doc.firstChild!.attrs).toMatchObject({ markRun: small, textAlign: 'center' });
    editor.destroy();
  });

  it('gives the joined block the lower one\'s font as its mark, or none', () => {
    let editor = two({ markRun: big }, { fontSize: '20pt' });
    editor.commands.setTextSelection(8);
    editor.commands.joinBackward();
    expect(editor.state.doc.firstChild!.attrs.markRun).toEqual([{ type: 'textStyle', attrs: { fontSize: '20pt' } }]);
    editor.destroy();
    editor = two({ markRun: big }, {});
    editor.commands.setTextSelection(8);
    editor.commands.joinBackward();
    expect(editor.state.doc.firstChild!.attrs.markRun).toBeNull();
    // Undone, both marks are back as they were.
    editor.commands.undo();
    expect([0, 1].map((i) => editor.state.doc.child(i).attrs.markRun)).toEqual([big, null]);
    editor.destroy();
  });

  it('leaves a join of blocks without marks alone', () => {
    const editor = two({ fontSize: '14pt' }, { fontSize: '20pt' });
    editor.commands.setTextSelection(8);
    editor.commands.joinBackward();
    expect(editor.state.doc.firstChild!.attrs).toMatchObject({ fontSize: '14pt', markRun: null });
    editor.destroy();
  });

  it.each([
    ['in the middle', 3, [null, big], [null, null]],
    ['at the end', 6, [big, null], [null, '36pt']],
  ])('splits a list item %s as a paragraph', (_name, at, runs, sizes) => {
    const editor = new Editor({ extensions, content: { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [para('Hello', { markRun: big })] }] }] } });
    editor.commands.setTextSelection(at + 2);
    expect(editor.commands.splitListItem('listItem')).toBe(true);
    const items = [0, 1].map((i) => editor.state.doc.firstChild!.child(i).firstChild!);
    expect(items.map((p) => p.attrs.markRun)).toEqual(runs);
    expect(items.map((p) => p.attrs.fontSize)).toEqual(sizes);
    editor.destroy();
  });
});

// A recorded format change of the mark (w:pPr/w:rPr/w:rPrChange) goes back out where it came.
describe('a recorded format change of the paragraph mark', () => {
  const change = (sz: number) => `<w:rPrChange w:id="7" w:author="Ann" w:date="2026-01-02T03:04:05Z"><w:rPr><w:sz w:val="${sz}"/></w:rPr></w:rPrChange>`;
  it('from the style\'s size is still a valid change', async () => {
    const res = open(marked(`<w:sz w:val="72"/>${change(20)}`, 20));
    expect(await docXml(res.content, res.styles)).toMatch(/<w:pPr>(?:(?!<\/w:pPr>).)*<w:rPrChange [^>]*w:author="Ann"[^>]*><w:rPr\/>/);
    if (hasXmllint) expect(validateDocx(unzipSync(await save(res.content, res.styles)))).toEqual([]);
  });
  it('survives DOCX and leaves nothing behind in ODT', async () => {
    const res = open(marked(`<w:sz w:val="72"/>${change(48)}`, 20));
    const p = (res.content as N).content[0];
    const fc = p.attrs.markRun.find((m: N) => m.type === 'formatChange');
    expect(fc?.attrs).toMatchObject({ author: 'Ann', date: '2026-01-02T03:04:05' });
    const xml = await docXml(res.content, res.styles);
    expect(xml).toMatch(/<w:pPr>(?:(?!<\/w:pPr>).)*<w:rPrChange [^>]*w:author="Ann"[^>]*><w:rPr>(?:(?!<\/w:rPr>).)*<w:sz w:val="48"\/>/);
    const back = importDocx(await save(res.content, res.styles)).content as N;
    expect(back.content[0].attrs.markRun.find((m: N) => m.type === 'formatChange')?.attrs).toMatchObject({ author: 'Ann', old: fc.attrs.old });
    if (hasXmllint) expect(validateDocx(unzipSync(await save(res.content, res.styles)))).toEqual([]);
    const odt = await buildOdt(res.content as N, MARGINS, 'portrait', undefined, null, 'A4', res.styles);
    const content = strFromU8(unzipSync(odt)['content.xml']);
    expect(content).not.toContain('\uE05B');
    expect(content).not.toContain('text:format-change');
    expect(ts((importOdt(odt).content as N).content[0].attrs.markRun).fontSize).toBe('36pt');
  });
});

// Without a mark of its own nothing changes: no marker style, no sentinel, and the mark's
// rPr in DOCX is the block's own font as before.
describe('a document without marks of their own', () => {
  const big14 = [{ type: 'textStyle', attrs: { fontSize: '14pt' } }];
  const plainDocx = '<w:p><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:t>Resized text</w:t></w:r></w:p>'
    + '<w:p><w:pPr><w:rPr><w:sz w:val="28"/></w:rPr></w:pPr><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:t>Mark like text</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>Plain</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t> bold end</w:t></w:r></w:p>';
  const withMark = (n: N, out: N[] = []) => { if (n.attrs?.markRun) out.push(n); n.content?.forEach((c: N) => withMark(c, out)); return out; };

  it.each(['DOCX', 'ODT', 'editor'])('from %s exports without one', async (from) => {
    const res0 = open(plainDocx);
    const res: N = from === 'DOCX' ? res0
      : from === 'ODT' ? importOdt(await buildOdt(res0.content as N, MARGINS, 'portrait', undefined, null, 'A4', res0.styles))
      : { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Big', marks: big14 }] }, { type: 'paragraph', content: [{ type: 'text', text: 'Line' }, { type: 'hardBreak' }] }] }, styles: res0.styles };
    expect(withMark(res.content)).toEqual([]);
    const content = strFromU8(unzipSync(await buildOdt(res.content, MARGINS, 'portrait', undefined, null, 'A4', res.styles))['content.xml']);
    expect(content).not.toContain('marker-style-name');
    expect(content).not.toContain('\uE05B');
    const xml = await docXml(res.content, res.styles);
    if (from !== 'editor') expect(markRPr(xml)).toContain('<w:sz w:val="28"/>');
    expect(xml).not.toContain('w:rPrChange');
  });
});

// A block without text is its paragraph mark: formatting set there, at a caret or over a
// range (cells selected among it), stays on the block, comes back to a caret entering it,
// is what typing takes, and goes out in both formats.
describe('the paragraph mark of a block without text', () => {
  const empty = () => ({ type: 'paragraph' });
  const table = (rows: number, cols: number, cell: () => N = () => empty()) => ({ type: 'table', content: Array.from({ length: rows }, () => ({ type: 'tableRow', content: Array.from({ length: cols }, () => ({ type: 'tableCell', content: [cell()] })) })) });
  const make = (content: N[]) => new Editor({ extensions, content: { type: 'doc', content } });
  const blocks = (e: Editor) => { const out: N[] = []; e.state.doc.descendants((n) => { if (n.isTextblock) out.push(n); }); return out; };
  const away = (e: Editor) => e.commands.setTextSelection(e.state.doc.content.size - 1);
  const cellsOf = (e: Editor) => { const out: number[] = []; e.state.doc.descendants((n, pos) => { if (n.type.name === 'tableCell') out.push(pos); }); return out; };

  // [blocks, the text deleted (or the cells), what is typed there after it]
  const BIG = '<span style="font-family: Arial; font-size: 20pt; color: #ff0000"><strong>bold</strong></span>';
  const row = (...cells: string[]) => `<table><tbody><tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr></tbody></table><p>end</p>`;
  const LOOK = ['Arial', '20pt', '#FF0000', true];
  it.each<[string, string, string, unknown[]]>([
    ['a cell', row(`<p>${BIG}</p>`, '<p>b</p>'), 'cells', LOOK],
    ['several cells', row(`<p>${BIG}</p>`, `<p>${BIG}</p>`), 'cells', LOOK],
    ['a cell of a list', row(`<ul><li><p>${BIG}</p></li></ul>`), 'cells', LOOK],
    ['a cell of two paragraphs, as its last one', row(`<p>plain</p><p>${BIG}</p>`), 'cells', LOOK],
    ['a cell ending in plain text', row(`<p>${BIG}</p><p>plain</p>`), 'cells', []],
    ['the text of a cell', row(`<p>${BIG}</p>`), 'text', LOOK],
    ['a paragraph', `<p>${BIG}</p><p>end</p>`, 'text', LOOK],
    ['two paragraphs, as the last one', `<p>plain</p><p>${BIG}</p><p>end</p>`, 'text', LOOK],
    ['a paragraph ending in a link', `<p>${BIG}<a href="https://example.org"><em>link</em></a></p><p>end</p>`, 'text', LOOK],
    ['a plain paragraph', '<p>plain</p><p>end</p>', 'text', []],
  ])('keeps the format the deleted text of %s ended in', (_name, html, what, want) => {
    for (const remove of ['delete', 'cut'] as const) for (const leaves of [false, true]) {
      const e = new Editor({ extensions, content: html }), before = e.getJSON(), at = cellsOf(e);
      if (what === 'cells') e.commands.setCellSelection({ anchorCell: at[0], headCell: at.at(-1)! });
      else {
        const found: number[] = [];
        e.state.doc.descendants((n, pos) => { if (n.isText && n.text !== 'end') found.push(pos, pos + n.nodeSize); });
        e.commands.setTextSelection({ from: found[0], to: found.at(-1)! });
      }
      if (remove === 'cut' || what === 'text') e.view.dispatch(e.state.tr.deleteSelection());
      else deleteCellSelection(e.state, e.view.dispatch);
      const wiped = blocks(e).filter((n) => !n.content.size).length;
      expect(wiped).toBe(what === 'cells' ? at.length : 1);
      if (leaves) away(e);
      let first = 0;
      e.state.doc.descendants((n, pos) => { if (!first && n.isTextblock && !n.content.size) first = pos + 1; });
      e.commands.setTextSelection(first);
      e.view.dispatch(e.state.tr.insertText('X'));
      const typed = blocks(e).find((n) => n.textContent === 'X')!.firstChild!;
      const { fontFamily, fontSize, color } = ts(typed.marks);
      expect([fontFamily, fontSize, color, typed.marks.some((m: N) => m.type.name === 'bold') || null].filter(Boolean), `${remove}, ${leaves}`).toEqual(want);
      while (e.commands.undo());
      expect(e.getJSON()).toEqual(before);
      e.destroy();
    }
  });

  it('keeps what a caret set there after the caret leaves and comes back', async () => {
    const editor = make([empty(), { type: 'paragraph', content: [{ type: 'text', text: 'Elsewhere' }] }]);
    editor.commands.setTextSelection(1);
    editor.chain().setFontFamily('Arial').toggleBold().setColor('#FF0000').run();
    away(editor);
    expect(editor.state.doc.firstChild!.attrs.fontFamily).toBe('Arial');
    editor.commands.setTextSelection(1);
    const { uniformFont } = await import('../../src/lib/utils/selectionFormat');
    const { formatActive, shownColor } = await import('../../src/lib/editor/styleToggle');
    expect(uniformFont(editor.state)).toBe('Arial');
    expect(formatActive(editor.state, 'bold')).toBe(true);
    expect(shownColor(editor.state, 'color')).toBe('#FF0000');
    editor.commands.insertContent('Typed');
    const text = editor.state.doc.firstChild!.firstChild!;
    expect(text.marks.map((m) => m.type.name).sort()).toEqual(['bold', 'textStyle']);
    expect(text.marks.find((m) => m.type.name === 'textStyle')!.attrs.color).toBe('#FF0000');
    // Undone, the typing goes, the format stays; undone once more, so does it.
    editor.commands.undo();
    expect(editor.state.doc.firstChild!.attrs.fontFamily).toBe('Arial');
    while (editor.state.doc.firstChild!.attrs.fontFamily || editor.state.doc.firstChild!.attrs.markRun) expect(editor.commands.undo()).toBe(true);
    editor.commands.redo();
    expect(editor.state.doc.firstChild!.attrs.fontFamily ?? editor.state.doc.firstChild!.attrs.markRun).toBeTruthy();
    editor.destroy();
  });

  it.each(['body', 'header'])('in the %s: Enter, a list item, clearing and recording keep to the mark', async (where) => {
    const { zoneExtensions } = await import('../../src/lib/editor/extensions');
    const { setRecordChanges } = await import('../../src/lib/storage/trackChanges.svelte');
    const list = { type: 'bulletList', content: [{ type: 'listItem', content: [empty()] }] };
    const editor = new Editor({ extensions: where === 'body' ? extensions : zoneExtensions(''), content: { type: 'doc', content: [empty(), list, { type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] } });
    editor.commands.setTextSelection(1);
    editor.chain().setFontFamily('Arial').toggleItalic().run();
    editor.commands.splitBlock();
    // The new block below carries the mark, and a caret there types with it.
    expect(editor.state.doc.child(1).attrs).toMatchObject({ fontFamily: 'Arial', markRun: [{ type: 'italic' }] });
    away(editor);
    editor.commands.setTextSelection(3);
    editor.commands.insertContent('y');
    expect(editor.state.doc.child(1).firstChild!.marks.some((m) => m.type.name === 'italic')).toBe(true);
    // The empty list item.
    const item = 2 + editor.state.doc.child(0).nodeSize + editor.state.doc.child(1).nodeSize + 1;
    editor.commands.setTextSelection(item);
    editor.commands.setFontSize('20pt');
    away(editor);
    expect(editor.state.doc.child(2).firstChild!.firstChild!.attrs.fontSize).toBe('20pt');
    // Clearing the character formatting at a caret there resets the whole mark.
    editor.commands.setTextSelection(1);
    editor.commands.clearCharacterFormatting();
    expect(editor.state.doc.child(0).attrs).toMatchObject({ fontFamily: null, markRun: null });
    // Recorded, the mark changes as the block's format does, and nothing is lost.
    setRecordChanges(true);
    editor.commands.setTextSelection(1);
    editor.commands.toggleBold();
    away(editor);
    setRecordChanges(false);
    expect(editor.state.doc.child(0).attrs.markRun).toEqual([{ type: 'bold' }]);
    editor.destroy();
  });

  // What is set or switched off at the caret holds in the next paragraph, typed on or after
  // the caret left it and came back, whatever the block's mark took on while it was empty.
  type Step = (e: Editor) => unknown;
  const type = (text: string): Step => (e) => e.view.dispatch(e.state.tr.insertText(text));
  const bold: Step = (e) => e.commands.toggleBold(), italic: Step = (e) => e.commands.toggleItalic(), under: Step = (e) => e.commands.toggleUnderline();
  const size = (v: string): Step => (e) => e.commands.setFontSize(v), color = (v: string): Step => (e) => e.commands.setColor(v), font = (v: string): Step => (e) => e.commands.setFontFamily(v);
  const enter: Step = (e) => e.commands.first(({ commands }) => [() => commands.splitListItem('listItem'), () => commands.splitBlock()]);
  const select: Step = (e) => { const { $from } = e.state.selection; e.commands.setTextSelection({ from: $from.start(), to: $from.end() }); };
  const end: Step = (e) => e.commands.setTextSelection(e.state.selection.$to.end());
  const back = (n: number): Step => (e) => e.commands.setTextSelection(e.state.selection.from - n);
  const heading = () => ({ type: 'heading', attrs: { level: 1 } });
  const P = (...marks: string[]) => marks;
  it.each<[string, N, Step[], string[]]>([
    ['bold off, Enter', empty(), [bold, type('a'), bold, enter], P()],
    ['bold off, two Enters', empty(), [bold, type('a'), bold, enter, enter], P()],
    ['bold off, text, Enter', empty(), [bold, type('a'), bold, type('b'), enter], P()],
    ['bold kept', empty(), [bold, type('a'), enter], P('bold')],
    ['bold off and on', empty(), [bold, type('a'), bold, bold, enter], P('bold')],
    ['bold on at the end', empty(), [type('a'), bold, enter], P('bold')],
    ['one of three off', empty(), [bold, italic, under, type('a'), italic, enter], P('bold', 'underline')],
    ['another on beside a mark', empty(), [italic, type('a'), bold, enter], P('bold', 'italic')],
    ['the whole text made plain, Enter', empty(), [bold, type('a'), select, bold, end, enter], P()],
    ['a size', empty(), [size('24pt'), type('a'), size('12pt'), enter], P('fontSize 12pt')],
    ['a size, text', empty(), [size('24pt'), type('a'), size('12pt'), type('b'), enter], P('fontSize 12pt')],
    ['a colour', empty(), [color('#ff0000'), type('a'), color('#0000ff'), type('b'), enter], P('color #0000FF')],
    ['a colour taken off', empty(), [color('#ff0000'), type('a'), (e) => e.commands.unsetColor(), enter], P()],
    ['a font', empty(), [font('Arial'), type('a'), font('Georgia'), enter], P('fontFamily Georgia')],
    ['a list item', { type: 'bulletList', content: [{ type: 'listItem', content: [empty()] }] }, [bold, type('a'), bold, enter], P()],
    ['a table cell', table(1, 1), [bold, type('a'), bold, enter], P()],
    ['a heading\'s own bold off', heading(), [bold, type('a'), enter], P()],
    ['a style bold by itself, its bold off', { type: 'paragraph', attrs: { styleName: 'Loud' } }, [bold, type('a'), enter], P('fontWeight normal')],
    ['a cut in the middle', empty(), [bold, type('ab'), back(1), bold, enter], P()],
  ])('%s: the next paragraph types so', async (_, block, steps, want) => {
    const { setStyleSheet, styleSheet } = await import('../../src/lib/styles/sheet.svelte');
    const sheet = styleSheet();
    setStyleSheet({ ...sheet, paragraph: { ...sheet.paragraph, Loud: { name: 'Loud', parent: 'Standard', next: null, builtin: false, para: {}, text: { bold: true } } } });
    for (const leave of [false, true]) {
      const editor = make([block, { type: 'paragraph', content: [{ type: 'text', text: 'Elsewhere' }] }]);
      let at = 0;
      editor.state.doc.descendants((n, pos) => { if (n.isTextblock && !at) at = pos + 1; });
      editor.commands.setTextSelection(at);
      for (const step of steps) step(editor);
      if (leave && !editor.state.selection.$from.parent.content.size) { at = editor.state.selection.from; away(editor); editor.commands.setTextSelection(at); }
      type('X')(editor);
      let marks: string[] = [];
      editor.state.doc.descendants((n) => {
        if (n.isText && n.text!.includes('X')) marks = n.marks.flatMap((m) => (m.type.name === 'textStyle'
          ? Object.entries(m.attrs).filter(([, v]) => v != null).map(([k, v]) => `${k} ${v}`) : [m.type.name]));
      });
      expect(marks.sort(), leave ? 'after coming back' : 'typed on').toEqual([...want].sort());
      editor.destroy();
    }
    setStyleSheet(sheet);
  });

  it('formats every empty cell of a table selected whole, and a mixed selection\'s empty blocks', async () => {
    const editor = make([table(2, 2), { type: 'paragraph', content: [{ type: 'text', text: 'Text' }] }, empty()]);
    const { CellSelection } = await import('@tiptap/pm/tables');
    const cells = cellsOf(editor);
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0], cells[3])));
    // As the ribbon does it: the saved range put back first.
    const { from, to } = editor.state.selection;
    editor.chain().setTextSelection({ from, to }).setFontFamily('Arial').toggleBold().run();
    const { uniformFont } = await import('../../src/lib/utils/selectionFormat');
    expect(uniformFont(editor.state)).toBe('Arial');
    const inCells = blocks(editor).slice(0, 4);
    expect(inCells.map((b) => b.attrs.fontFamily)).toEqual(['Arial', 'Arial', 'Arial', 'Arial']);
    expect(inCells.every((b) => b.attrs.markRun?.[0]?.type === 'bold')).toBe(true);
    // Text and an empty paragraph together.
    const textAt = editor.state.doc.child(0).nodeSize;
    editor.commands.setTextSelection({ from: textAt + 1, to: editor.state.doc.content.size - 1 });
    editor.commands.setFontFamily('Courier New');
    const [p, e] = blocks(editor).slice(4);
    expect(p.firstChild!.marks[0].attrs.fontFamily).toBe('Courier New');
    expect(e.attrs.fontFamily).toBe('Courier New');
    editor.destroy();
  });

  it('keeps what a caret switched on when a picker puts the caret back, in text and an empty cell', () => {
    for (const content of [[{ type: 'paragraph', content: [{ type: 'text', text: 'Text' }] }], [table(1, 1)]]) {
      const editor = make(content);
      const at = content[0].type === 'table' ? 4 : 3;
      editor.commands.setTextSelection(at);
      editor.commands.toggleBold();
      editor.chain().setTextSelection({ from: at, to: at }).setFontFamily('Arial').run();
      expect((editor.state.storedMarks ?? []).map((m) => m.type.name).sort()).toEqual(['bold', 'textStyle']);
      editor.destroy();
    }
  });

  it('formats the text of every selected cell, not the head cell alone', async () => {
    const cell = () => ({ type: 'paragraph', content: [{ type: 'text', text: 'abc' }] });
    const editor = make([table(2, 3, cell)]);
    const { CellSelection } = await import('@tiptap/pm/tables');
    const cells = cellsOf(editor);
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[1], cells[4])));
    const { from, to } = editor.state.selection;
    editor.chain().setTextSelection({ from, to }).setFontFamily('Arial').run();
    const fonts = blocks(editor).slice(0, 6).map((b) => b.firstChild!.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontFamily ?? null);
    expect(fonts).toEqual([null, 'Arial', null, null, 'Arial', null]);
    editor.destroy();
  });

  it.each(['DOCX', 'ODT'])('goes out and back in through %s, in cells too', async (format) => {
    const font = { fontFamily: 'Arial', fontSize: '16pt' };
    const run = [{ type: 'textStyle', attrs: { color: '#FF0000' } }, { type: 'bold' }];
    const p = { type: 'paragraph', attrs: { ...font, markRun: run } };
    const doc = { type: 'doc', content: [p, table(1, 1, () => p), { type: 'paragraph', content: [{ type: 'text', text: 'Plain' }] }, empty()] };
    const res0 = open('<w:p/>');
    const bytes = format === 'DOCX' ? await save(doc, res0.styles) : await buildOdt(doc as N, MARGINS, 'portrait', undefined, null, 'A4', res0.styles);
    if (hasXmllint) expect(format === 'DOCX' ? validateDocx(unzipSync(bytes)) : validateOdt(unzipSync(bytes))).toEqual([]);
    const back = (format === 'DOCX' ? importDocx(bytes) : importOdt(bytes)).content as N;
    const cellP = back.content[1].content[0].content[0].content[0];
    for (const b of [back.content[0], cellP]) {
      expect(b.attrs).toMatchObject(font);
      expect(b.attrs.markRun).toEqual(run);
    }
    const withRun: N[] = [];
    const walk = (n: N) => { if (n.attrs?.markRun) withRun.push(n); n.content?.forEach(walk); };
    walk(back);
    expect(withRun.length).toBe(2);
    if (format === 'ODT') expect(strFromU8(unzipSync(bytes)['content.xml'])).not.toContain('');
  });

  // A mark's marks are a set: held in the schema's order, as a text's are, and without the
  // attrs at their defaults, whichever way a command or a file gives them; so read back as held.
  it('holds its marks in the schema\'s order, and reads them back so', async () => {
    const { getSchema } = await import('@tiptap/core');
    const { MARK_ORDER } = await import('../../src/lib/utils/markRun');
    expect(MARK_ORDER).toEqual(Object.keys(getSchema(extensions).marks));
    const editor = make([empty(), { type: 'paragraph', content: [{ type: 'text', text: 'x' }] }]);
    editor.commands.setTextSelection(1);
    editor.chain().toggleUnderline().setTextEffect('relief', 'engraved').run();
    away(editor);
    const held = editor.getJSON().content![0].attrs!.markRun as N[];
    expect(held).toEqual([{ type: 'textStyle', attrs: { relief: 'engraved' } }, { type: 'underline' }]);
    const styles = open('<w:p/>').styles;
    for (const format of ['DOCX', 'ODT']) {
      const bytes = format === 'DOCX' ? await save(editor.getJSON(), styles) : await buildOdt(editor.getJSON() as N, MARGINS, 'portrait', undefined, null, 'A4', styles);
      const back = ((format === 'DOCX' ? importDocx(bytes) : importOdt(bytes)).content as N).content[0].attrs.markRun as N[];
      expect(back, format).toEqual(held);
    }
    editor.destroy();
  });

  // Word's new run takes the mark's w:rPr, size included: text typed there holds the size
  // itself, so a join or a save to DOCX and back leaves it at the size it was typed in.
  it('types with the mark\'s font too, which a join and DOCX keep', async () => {
    const editor = make([{ type: 'paragraph', content: [{ type: 'text', text: 'abc' }] }, empty(), { type: 'paragraph', content: [{ type: 'text', text: 'x' }] }]);
    editor.commands.setTextSelection(6);
    editor.commands.setFontSize('21pt');
    away(editor);
    editor.commands.setTextSelection(6);
    editor.commands.insertContent('42');
    const typed = editor.state.doc.child(1).firstChild!;
    expect(typed.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontSize).toBe('21pt');
    const back = importDocx(await save(editor.getJSON() as N, open('<w:p/>').styles)).content as N;
    expect(ts(back.content[1].content[0].marks).fontSize).toBe('21pt');
    editor.commands.setTextSelection(6);
    editor.commands.joinBackward();
    const joined = editor.state.doc.child(0);
    expect(joined.textContent).toBe('abc42');
    expect(joined.lastChild!.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontSize).toBe('21pt');
    editor.destroy();
  });

  // The shared doc redraws the text on an undo and on another client's edit, which takes a
  // caret's stored marks with it; the caret types on with the mark of the block it stands in.
  const places: Record<string, (p: N) => N> = {
    paragraph: (p) => p,
    heading: (p) => ({ ...p, type: 'heading', attrs: { level: 2 } }),
    'list item': (p) => ({ type: 'bulletList', content: [{ type: 'listItem', content: [p] }] }),
    cell: (p) => table(1, 1, () => p),
    'text box': (p) => ({ type: 'paragraph', content: [{ type: 'textBox', content: [p] }] }),
  };
  it.each(Object.keys(places).flatMap((where) => [[where, 'an undo'], [where, 'another client\'s edit']]))('in a %s: types with the mark after %s in a shared doc', (where, how) => {
    const editor = make([places[where](empty()), { type: 'paragraph', content: [{ type: 'text', text: 'abc' }] }]);
    const ydoc = new Y.Doc(), undo = attachYjsUndo(editor, ydoc);
    let at = -1;
    editor.state.doc.descendants((n, pos) => { if (n.isTextblock && !n.content.size) at = pos + 1; });
    editor.commands.setTextSelection(at);
    editor.chain().setFontSize('21pt').setFontFamily('Arial').setColor('#ff0000').run();
    editor.commands.toggleUnderline();
    const marks = editor.state.storedMarks;
    undo.undoManager.stopCapturing();
    if (how === 'an undo') {
      editor.view.dispatch(editor.state.tr.insertText(' new', editor.state.doc.content.size - 1));
      editor.commands.undo();
    } else {
      const peer = new Y.Doc();
      Y.applyUpdate(peer, Y.encodeStateAsUpdate(ydoc));
      ((peer.getXmlFragment('body').get(1) as Y.XmlElement).get(0) as Y.XmlText).insert(3, ' new');
      Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(peer), 'relay');
    }
    expect(editor.state.doc.lastChild!.textContent).toBe(how === 'an undo' ? 'abc' : 'abc new');
    expect(editor.state.selection.from).toBe(at);
    expect(editor.state.storedMarks).toEqual(marks);
    editor.view.dispatch(editor.state.tr.insertText('42'));
    let typed: readonly N[] = [];
    editor.state.doc.descendants((n) => { if (n.text === '42') typed = n.marks; });
    expect(typed.map((m) => m.type.name).sort()).toEqual(['textStyle', 'underline']);
    expect(typed.find((m) => m.type.name === 'textStyle').attrs).toMatchObject({ fontSize: '21pt', fontFamily: 'Arial', color: '#FF0000' });
    undo.detach();
    editor.destroy();
  });
});

it('keeps a line\'s mark beside a box holding a formatted empty line', async () => {
  const box = { type: 'textBox', attrs: { width: 280, height: 96 }, content: [{ type: 'paragraph', attrs: { markRun: [{ type: 'superscript' }] } }] };
  const doc = { type: 'doc', content: [{ type: 'paragraph', attrs: { markRun: [{ type: 'subscript' }] }, content: [box, { type: 'text', text: 'X' }] }] };
  for (const back of [importOdt(await buildOdt(doc)), importDocx(await buildDocx(doc))]) {
    const p = (back.content as N).content[0];
    expect([p, p.content[0].content[0]].map((b) => b.attrs?.markRun)).toEqual([[{ type: 'subscript' }], [{ type: 'superscript' }]]);
  }
});

it.each(['<w:vanish/>', '<w:ins w:id="1" w:author="A" w:date="2026-01-01T00:00:00Z"/>'])('reads no look from a mark that is only %s', (mark) => {
  expect((open(marked(mark, 28, '')).content as N).content[0].attrs.markRun ?? null).toBeNull();
});

describe('what goes in at the caret is in the format chosen there, and typing goes on in it', () => {
  const type = (e: Editor, text: string) => {
    const { from, to } = e.state.selection;
    if (!e.view.someProp('handleTextInput', (f) => f(e.view, from, to, text, () => e.state.tr.insertText(text, from, to)))) e.view.dispatch(e.state.tr.insertText(text, from, to));
  };
  const look = (marks: readonly N[] = []) => `${ts(marks).fontSize} ${ts(marks).fontFamily} ${marks.some((m) => (m.type.name ?? m.type) === 'bold')}`;
  const nine = (e: Editor) => e.chain().setFontSize('9pt').setFontFamily('Arial').setMark('bold').run();
  const NINE = '9pt Arial true';
  const openZone = (zone: boolean) => new Editor({ element: document.createElement('div'), extensions: zone ? zoneExtensions('', true) : extensions, content: '<p></p>' });
  const marksOf = (e: Editor, hit: (n: N) => boolean) => {
    let marks: readonly N[] | null = null;
    e.state.doc.descendants((n) => { if (hit(n)) marks = n.marks; });
    return marks ?? [];
  };
  const PLACES: [string, (e: Editor) => void][] = [
    ['an empty paragraph', nine],
    ['plain text', (e) => { e.commands.insertContent('abc'); nine(e); }],
    ['text in it', (e) => { nine(e); type(e, 'a'); }],
    ['a selection', (e) => { e.commands.insertContent('abcdef'); e.commands.setTextSelection({ from: 3, to: 5 }); nine(e); }],
  ];
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
  // The node that goes in; null for an object that shows no format of its own.
  const INSERTS: [string, string | null, (e: Editor) => unknown, zoneOnly?: boolean][] = [
    ['page number', 'pageNumber', (e) => insertPageField(e, 'pageNumber')],
    ['page count', 'pageCount', (e) => insertPageField(e, 'pageCount')],
    ['chapter', 'chapterField', (e) => insertPageField(e, 'chapterField'), true],
    ['date', 'dateTimeField', (e) => e.commands.insertDateTimeField({ kind: 'date', format: 'D', fixed: false } as N)],
    ['citation', 'bibliographyEntry', (e) => e.commands.insertBibliographyEntry({ identifier: 'A', type: 'book', fields: {} } as N)],
    ['ruby', 'ruby', (e) => e.commands.insertRuby({ base: 'x', text: 'y' })],
    ['check box', 'contentControl', (e) => e.commands.insertContentControl('checkbox')],
    ['line break', 'hardBreak', (e) => e.commands.setHardBreak()],
    ['index entry', null, (e) => e.commands.insertIndexEntry('x')],
    ['picture', null, (e) => e.commands.setImage({ src: PNG } as N)],
    ['bookmark', null, (e) => e.state.selection.empty && e.commands.setBookmark('b')],
    ['hidden paragraph', null, (e) => e.commands.setHiddenParagraph('a == 1')],
  ];
  it.each(INSERTS)('%s', (_name, node, insert, zoneOnly) => {
    for (const zone of zoneOnly ? [true] : [false, true]) for (const [place, at] of PLACES) {
      const e = openZone(zone);
      at(e);
      insert(e);
      if (node) expect(look(marksOf(e, (n) => n.type.name === node)), place).toBe(NINE);
      type(e, 'Z');
      expect(look(marksOf(e, (n) => !!n.text?.includes('Z'))), place).toBe(NINE);
      e.destroy();
    }
  });
  it('typing behind a footnote reference goes on in the text before it, a link aside', () => {
    const e = openZone(false);
    nine(e);
    type(e, 'a');
    e.commands.insertNote('footnote');
    e.commands.setTextSelection(3);
    type(e, 'Z');
    expect(look(marksOf(e, (n) => n.text === 'Z'))).toBe(NINE);
    e.commands.setContent(`<p><a href="https://a.example">link</a><img src="${PNG}"></p>`);
    e.commands.setTextSelection(6);
    type(e, 'Z');
    expect(marksOf(e, (n) => n.text === 'Z')).toEqual([]);
    e.destroy();
  });
  it('a footer\'s page numbers keep it in both files, and where another preset moves them', async () => {
    const e = openZone(true);
    nine(e);
    type(e, 'P');
    insertPageField(e, 'pageNumber');
    type(e, '/');
    insertPageField(e, 'pageCount');
    const hf = { ...EMPTY_HF_SET, footer: e.getJSON() } as N;
    const body = { type: 'doc', content: [{ type: 'paragraph' }] };
    const files = [importDocx(await save(body, builtinStyleSheet(), hf)), await importOdt(await buildOdt(body as N, MARGINS, 'portrait', hf, null, 'A4', builtinStyleSheet()))] as N[];
    for (const { footer } of files) {
      const line = (footer.content as N[])[0];
      const size = (n: N) => ts(n.marks).fontSize ?? line.attrs?.fontSize;
      expect(line.content.map((n: N) => [n.type, size(n), !!n.marks?.some((m: N) => m.type === 'bold')]))
        .toEqual(['text', 'pageNumber', 'text', 'pageCount'].map((t) => [t, '9pt', true]));
    }
    placePageNumber(e, 'right', false);
    expect(look(marksOf(e, (n) => n.type.name === 'pageNumber'))).toBe(NINE);
    e.destroy();
  });
});
