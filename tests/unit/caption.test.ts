// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { Schema } from '@tiptap/pm/model';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import TextAlign from '@tiptap/extension-text-align';
import { sequenceFields, seqCategoryFromName, seqCategoryOf, SequenceField, captionPlacement, sequenceFieldText } from '../../src/lib/editor/extensions/caption';
import { decimalOutline } from '../../src/lib/styles/outlineNumbering';

// The numbering rule both word processors apply: one counter per category, in document
// order. A schema of its own keeps the check off the editor's full extension list.
const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    heading: { group: 'block', content: 'inline*', attrs: { level: { default: 1 } }, toDOM: () => ['h1', 0] },
    text: { group: 'inline' },
    sequenceField: {
      group: 'inline', inline: true, atom: true,
      attrs: { category: { default: 'figure' }, number: { default: 1 }, chapterLevel: { default: 0 }, chapter: { default: '' } },
      toDOM: () => ['span'],
    },
  },
});

const seq = (category: string, number = 1, chapterLevel = 0) => schema.nodes.sequenceField.create({ category, number, chapterLevel });
const heading = (level: number) => schema.nodes.heading.create({ level }, schema.text('H'));
const para = (...content: ReturnType<typeof seq>[]) => schema.nodes.paragraph.create(null, content);

describe('sequenceFields', () => {
  it('counts each category on its own, in document order', () => {
    const doc = schema.nodes.doc.create(null, [
      para(seq('figure')), para(seq('table')), para(seq('figure')), para(seq('table')), para(seq('figure')),
    ]);
    expect(sequenceFields(doc).map((f) => `${f.node.attrs.category}${f.number}`))
      .toEqual(['figure1', 'table1', 'figure2', 'table2', 'figure3']);
  });

  it('numbers two fields in one paragraph left to right', () => {
    const doc = schema.nodes.doc.create(null, [para(seq('figure'), seq('figure'))]);
    expect(sequenceFields(doc).map((f) => f.number)).toEqual([1, 2]);
  });

  it('counts afresh in each chapter where the field shows its chapter number', () => {
    const doc = schema.nodes.doc.create(null, [
      heading(1), para(seq('equation', 1, 1)), heading(2), para(seq('equation', 1, 1)),
      heading(1), para(seq('equation', 1, 1)), para(seq('equation')), heading(2), para(seq('equation', 1, 2)),
    ]);
    const fields = sequenceFields(doc, decimalOutline());
    expect(fields.map((f) => f.number)).toEqual([1, 2, 1, 2, 1]);
    expect(fields.map((f) => sequenceFieldText({ attrs: { ...f.node.attrs, number: f.number, chapter: f.chapter } })))
      .toEqual(['1.1', '1.2', '2.1', '2', '2.1.1']);
  });

  // A file's heading numbering the editor does not model (none, or not yet adopted on open)
  // leaves the chapter the file cached; one the outline leaves unnumbered shows none.
  it.each([
    [null, '3'],
    [decimalOutline().map((l, i) => (i ? l : { ...l, format: 'none' as const })), ''],
    [decimalOutline(), '1'],
  ])('keeps a cached chapter only where no heading is numbered (%#)', (numbering, want) => {
    const field = schema.nodes.sequenceField.create({ category: 'figure', number: 1, chapterLevel: 1, chapter: '3' });
    const doc = schema.nodes.doc.create(null, [heading(1), para(field)]);
    expect(sequenceFields(doc, numbering).map((f) => f.chapter)).toEqual([want]);
  });

  it('reports the stale cached number, which is what triggers a renumber', () => {
    const doc = schema.nodes.doc.create(null, [para(seq('figure', 7))]);
    const [only] = sequenceFields(doc);
    expect(only.number).toBe(1);
    expect(only.node.attrs.number).toBe(7);
  });
});

describe('captionPlacement', () => {
  it('boxes the caption to a centred frame, and centres it in that box', () => {
    expect(captionPlacement(4.2, 4.2)).toEqual({ indent: 4.2, indentRight: 4.2, textAlign: 'center' });
  });

  it('leaves a frame against the far edge left-flush in its box', () => {
    // The indent is what lifts the caption clear of a side-wrapped frame: its lines
    // have no room beside the float and drop below it.
    expect(captionPlacement(9.45, 0)).toEqual({ indent: 9.45, indentRight: null, textAlign: null });
  });

  it('indents nothing for a frame that fills the column', () => {
    expect(captionPlacement(0, 0)).toEqual({ indent: null, indentRight: null, textAlign: null });
    expect(captionPlacement(0.02, 0.01)).toEqual({ indent: null, indentRight: null, textAlign: null });
  });
});

describe('insertCaption', () => {
  const makeEditor = (textAlign: string | null) => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    return new Editor({
      element: el,
      extensions: [Document, Paragraph, Text, SequenceField, TextAlign.configure({ types: ['paragraph'] })],
      content: { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign }, content: [{ type: 'text', text: 'picture' }] }] },
    });
  };
  const insert = (editor: Editor) =>
    editor.chain().focus().insertCaption({ category: 'figure', label: 'Figure', separator: ': ', text: 'x', above: false }).run();

  // No frame here, which is the fallback leg: a block without one has only its alignment.
  it('takes the alignment of the block it captions, so it stands under the picture', () => {
    const editor = makeEditor('center');
    insert(editor);
    const [, caption] = editor.getJSON().content as any[];
    expect(caption.attrs.textAlign).toBe('center');
    editor.destroy();
  });

  it('leaves the caption of an unaligned block unaligned', () => {
    const editor = makeEditor(null);
    insert(editor);
    const [, caption] = editor.getJSON().content as any[];
    expect(caption.attrs.textAlign ?? null).toBe(null);
    editor.destroy();
  });
});

// A floating picture and its caption share one borderless box that takes the picture's
// wrap and place, so the two move together; both formats keep the box with both inside.
describe('a floating picture\'s caption', () => {
  it('frames picture and caption together and keeps them framed through both formats', async () => {
    const { extensions } = await import('../../src/lib/editor/extensions');
    const { buildDocx } = await import('../../src/lib/export/docx');
    const { importDocx } = await import('../../src/lib/import/docx');
    const { buildOdt } = await import('../../src/lib/export/odt');
    const { importOdt } = await import('../../src/lib/import/odt');
    const { NodeSelection } = await import('@tiptap/pm/state');
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
    const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const el = document.createElement('div');
    document.body.appendChild(el);
    const editor = new Editor({ element: el, extensions, content: { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Text ' }, { type: 'image', attrs: { src, width: 200, height: 100, wrap: 'right', wrapOffsetY: 0.5 } }] }] } });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 6)));
    editor.chain().insertCaption({ category: 'figure', label: 'Figure', separator: ': ', text: 'A cat', above: false }).run();
    const framed = (json: any) => {
      let box: any = null;
      const walk = (n: any) => { if (n.type === 'textBox') box ??= n; (n.content ?? []).forEach(walk); };
      walk(json);
      const kids = (box?.content ?? []).flatMap((p: any) => (p.content ?? []).map((c: any) => c.type));
      return { wrap: box?.attrs?.wrap, kids };
    };
    const want = { wrap: 'right', kids: expect.arrayContaining(['image', 'sequenceField']) };
    expect(framed(editor.getJSON())).toMatchObject(want);
    const doc = editor.getJSON() as never;
    expect(framed(importDocx(await buildDocx(doc)).content)).toMatchObject(want);
    expect(framed(importOdt(await buildOdt(doc)).content)).toMatchObject(want);
    editor.destroy();
  });
});

describe('a numbered equation', () => {
  it('centres the formula on a tab, counts (n) at the right edge and keeps both through both formats', async () => {
    const { extensions } = await import('../../src/lib/editor/extensions');
    const { buildDocx } = await import('../../src/lib/export/docx');
    const { importDocx } = await import('../../src/lib/import/docx');
    const { buildOdt } = await import('../../src/lib/export/odt');
    const { importOdt } = await import('../../src/lib/import/odt');
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
    const eq = (latex: string) => ({ type: 'paragraph', attrs: { textAlign: 'center' }, content: [{ type: 'formula', attrs: { latex, display: true } }] });
    const editor = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content: [eq('a^2'), eq('b^2')] } });
    editor.commands.setTextSelection(1);
    expect(editor.commands.numberEquation()).toBe(true);
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1);
    expect(editor.commands.numberEquation()).toBe(true);
    // A numbered one is no longer alone in its paragraph.
    editor.commands.setTextSelection(1);
    expect(editor.can().numberEquation()).toBe(false);
    const read = (json: any) => (json.content as any[]).map((p) => ({
      stops: p.attrs?.tabStops,
      text: (p.content ?? []).map((c: any) => c.type === 'text' ? c.text : c.type === 'sequenceField' ? `#${c.attrs.category}${c.attrs.number}` : `[${c.type}]`).join(''),
    }));
    const want = [{ stops: '8.5c;17r', text: '\t[formula]\t(#equation1)' }, { stops: '8.5c;17r', text: '\t[formula]\t(#equation2)' }];
    expect(read(editor.getJSON())).toEqual(want);
    const doc = editor.getJSON() as never;
    expect(read(importDocx(await buildDocx(doc)).content)).toEqual(want);
    expect(read(importOdt(await buildOdt(doc)).content)).toEqual(want);
    editor.destroy();
  });
});

describe('category names', () => {
  it('reads both spellings of the picture counter, and any other name as its own', () => {
    expect(seqCategoryFromName('Illustration')).toBe('figure'); // LibreOffice's
    expect(seqCategoryFromName('Figure')).toBe('figure'); // Word's
    expect(seqCategoryFromName('Table')).toBe('table');
    expect(seqCategoryFromName('Equation')).toBe('equation');
    expect(seqCategoryFromName('Drawing')).toBe('Drawing');
    expect(seqCategoryFromName('')).toBeNull();
  });

  it('falls back to the picture category', () => {
    expect(seqCategoryOf('table')).toBe('table');
    expect(seqCategoryOf(null)).toBe('figure');
  });
});

// Every category, number format and chapter prefix is a real sequence field in both
// formats, and an index lists the category it names.
describe('caption categories through both formats', () => {
  const field = (category: string, format: string, chapterLevel: number, chapterSep: string, chapter: string, number: number) =>
    ({ type: 'sequenceField', attrs: { category, format, number, chapterLevel, chapterSep, chapter } });
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Equation ' }, field('equation', '1', 1, '-', '2', 3)] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Map ' }, field('Map', 'i', 0, '.', '', 1)] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Listing ' }, field('listing', 'A', 2, '.', '1.4', 1)] },
      { type: 'tableOfContents', attrs: { index: 'figures', seqCategory: 'equation', entries: [] } },
    ],
  };
  const seqs = (json: any) => {
    const out: any[] = [];
    const walk = (n: any) => { if (n.type === 'sequenceField') out.push(n.attrs); (n.content ?? []).forEach(walk); };
    walk(json);
    return out.map((a) => ({ category: a.category, format: a.format ?? '1', number: a.number, chapterLevel: a.chapterLevel ?? 0,
      ...(a.chapterLevel ? { chapterSep: a.chapterSep, chapter: a.chapter } : {}) }));
  };
  const index = (json: any) => json.content.find((n: any) => n.type === 'tableOfContents')?.attrs;
  const want = [
    { category: 'equation', format: '1', number: 3, chapterLevel: 1, chapterSep: '-', chapter: '2' },
    { category: 'Map', format: 'i', number: 1, chapterLevel: 0 },
    { category: 'listing', format: 'A', number: 1, chapterLevel: 2, chapterSep: '.', chapter: '1.4' },
  ];

  it('round-trips through DOCX and ODT', async () => {
    const { buildDocx } = await import('../../src/lib/export/docx');
    const { importDocx } = await import('../../src/lib/import/docx');
    const { buildOdt } = await import('../../src/lib/export/odt');
    const { importOdt } = await import('../../src/lib/import/odt');
    for (const back of [importDocx(await buildDocx(doc as never)).content, importOdt(await buildOdt(doc as never)).content]) {
      expect(seqs(back)).toEqual(want);
      expect(index(back)).toMatchObject({ index: 'figures', seqCategory: 'equation' });
    }
  });
});
