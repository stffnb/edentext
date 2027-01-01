// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Page breaks: which blocks carry one, how the editor splits at one, and how files write it.
import { describe, it, expect } from 'vitest';
import { getSchema, Editor } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import HardBreak from '@tiptap/extension-hard-break';
import { BulletList, ListItem } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader } from '@tiptap/extension-table';
import { ResizableTableRow } from '../../src/lib/editor/extensions/tableRow';
import { PageBreak } from '../../src/lib/editor/extensions/pageBreak';
import { extensions as fullExtensions } from '../../src/lib/editor/extensions';
import { SectionMerge } from '../../src/lib/editor/extensions/sectionMerge';
import { TableJoin } from '../../src/lib/editor/extensions/tableJoin';
import { unzipSync, strFromU8, strToU8 } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { docxOf } from '../docxFixture';
import { EMPTY_HF_SET } from '../../src/lib/storage/headerFooter';
import { documentLook } from '../../src/lib/storage/pageLayout.svelte';
import { importRtf } from '../../src/lib/import/rtf';
import { rtfDocument } from '../../src/lib/export/rtf';

// The break attr survives only where a file can hold it: a body block or a list item.
type N = any;
const exts = [Document, Paragraph, Text, BulletList, ListItem, Table, ResizableTableRow, TableCell, TableHeader, PageBreak, TableJoin];
const schema = getSchema(exts);
const P = (text: string): N => ({ type: 'paragraph', attrs: { breakBefore: 'page' }, content: [{ type: 'text', text }] });

const doc = schema.nodeFromJSON({
  type: 'doc',
  content: [
    P('body'),
    { type: 'bulletList', content: [{ type: 'listItem', content: [P('item')] }] },
    { type: 'table', content: [{ type: 'tableRow', content: [
      { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [P('cell')] }] }] },
  ],
});

describe('page break carriers', () => {
  it('clears the break in a table cell and keeps the body ones', () => {
    const plugins = (PageBreak as N).config.addProseMirrorPlugins.call({ options: { types: [] } });
    const state = EditorState.create({ schema, plugins });
    // The sweep reads what an edit brought in, as loading a file brings in everything.
    const after = state.apply(state.tr.replaceWith(0, state.doc.content.size, doc.content));
    const kept: string[] = [];
    after.doc.descendants((n) => { if (n.attrs.breakBefore === 'page') kept.push(n.textContent); });
    expect(kept).toEqual(['body', 'item']);
    // A break set in place on a cell's block goes the same way.
    let cell = -1;
    after.doc.descendants((n, pos) => { if (n.type.name === 'paragraph' && n.textContent === 'cell') cell = pos; });
    const again = after.apply(after.tr.setNodeAttribute(cell, 'breakBefore', 'page'));
    expect(again.doc.nodeAt(cell)?.attrs.breakBefore).toBeNull();
    // A section's opening paragraph pasted there loses both its marks at once.
    const opener = after.doc.nodeAt(cell)!.type.create({ breakBefore: 'page', sectionBreak: true });
    const pasted = after.applyTransaction(after.tr.insert(cell, opener)).state.doc.nodeAt(cell)!;
    expect([pasted.attrs.breakBefore, pasted.attrs.sectionBreak]).toEqual([null, null]);
  });
});

// Enter in a block that forces a page must not give the new block the break as well:
// the attr is the break itself, not paragraph formatting that a successor inherits.
function makeEditor() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return new Editor({
    element: el,
    extensions: [Document, Paragraph, Text, PageBreak],
    content: {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'lead' }] },
        { type: 'paragraph', attrs: { breakBefore: 'page' }, content: [{ type: 'text', text: 'page two' }] },
      ],
    },
  });
}
const breaks = (editor: Editor) => (editor.getJSON().content as N[]).map((n) => n.attrs?.breakBefore ?? null);

describe('page break before is not inherited on split', () => {
  it('leaves the block Enter opens at the end of the page-break block without one', () => {
    const editor = makeEditor();
    editor.commands.focus('end');
    editor.commands.splitBlock();
    expect(breaks(editor)).toEqual([null, 'page', null]);
    editor.destroy();
  });

  it('opens a second empty paragraph on a page just started at the document\'s end', () => {
    const editor = makeEditor();
    editor.commands.focus('end');
    editor.commands.insertPageBreak();
    editor.commands.splitBlock();
    expect(breaks(editor)).toEqual([null, 'page', 'page', null]);
    editor.destroy();
  });

  it('leaves the second half of a split page-break block without one', () => {
    const editor = makeEditor();
    editor.commands.setTextSelection(11); // between "page" and " two"
    editor.commands.splitBlock();
    expect(breaks(editor)).toEqual([null, 'page', null]);
    editor.destroy();
  });

  it('still marks the block Ctrl+Enter opens', () => {
    const editor = makeEditor();
    editor.commands.focus('end');
    editor.commands.insertPageBreak();
    expect(breaks(editor)).toEqual([null, 'page', 'page']);
    // Pressed again there: one more page, empty, the caret staying on the text.
    const block = editor.state.selection.$from.parent;
    editor.commands.insertPageBreak();
    expect(breaks(editor)).toEqual([null, 'page', 'page', 'page']);
    expect(editor.state.doc.child(2).textContent).toBe('');
    expect(editor.state.selection.$from.parent).toBe(editor.state.doc.child(3));
    expect(editor.state.doc.child(3).eq(block)).toBe(true);
    editor.destroy();
  });
  it('a blank page is an empty paragraph between two breaks, the caret on it', () => {
    const editor = makeEditor();
    editor.commands.setTextSelection(11);
    expect(editor.commands.insertBlankPage()).toBe(true);
    expect(breaks(editor)).toEqual([null, 'page', 'page', 'page']);
    expect(editor.state.doc.child(2).textContent).toBe('');
    expect(editor.state.selection.$from.parent).toBe(editor.state.doc.child(2));
    editor.destroy();
  });
});

// Ctrl+Enter acts only where a break reaches the file; elsewhere it is refused (the
// buttons read `can()`) and the key changes nothing.
describe('where Ctrl+Enter breaks the page', () => {
  const cell = (text: string): N => ({ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  const item = (text: string): N => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  const at = (ed: Editor, text: string, offset: number) => {
    let pos = -1;
    ed.state.doc.descendants((n, p) => { if (n.type.name === 'paragraph' && n.textContent === text) pos = p + 1 + offset; });
    ed.commands.setTextSelection(pos);
  };
  const make = () => new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: [HardBreak, ...exts], // the app's order
    content: { type: 'doc', content: [
      { type: 'bulletList', content: [item('onetwo'), item('three')] },
      { type: 'table', content: [{ type: 'tableRow', content: [cell('cell')] }] },
    ] },
  });

  it('opens the next item of a list on a new page', () => {
    const ed = make();
    at(ed, 'onetwo', 3);
    expect(ed.can().insertPageBreak()).toBe(true);
    ed.commands.insertPageBreak();
    const list = ed.state.doc.child(0);
    expect(list.childCount).toBe(3);
    expect(list.child(1).firstChild!.textContent).toBe('two');
    expect(list.child(1).firstChild!.attrs.breakBefore).toBe('page');
    expect(list.child(0).firstChild!.attrs.breakBefore).toBeNull();
    ed.destroy();
  });

  it('breaks before a body table\'s row; in a nested table the key leaves the cell alone', () => {
    const ed = make();
    at(ed, 'cell', 2);
    const press = () => {
      const key = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true });
      ed.view.dom.dispatchEvent(key);
      return key.defaultPrevented;
    };
    expect(ed.can().insertPageBreak()).toBe(true);
    expect(press()).toBe(true);
    // The first row: a paragraph opens above the table, which starts the new page.
    const table = ed.state.doc.child(2);
    expect(ed.state.doc.child(1).type.name).toBe('paragraph');
    expect(table.attrs.breakBefore).toBe('page');
    ed.commands.setContent({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [
      { type: 'tableCell', content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell('inner')] }] }] }] }] }] });
    at(ed, 'inner', 2);
    const before = ed.state.doc;
    expect(ed.can().insertPageBreak()).toBe(false);
    expect(press()).toBe(true);
    expect(ed.state.doc.eq(before)).toBe(true);
    ed.destroy();
  });
});

// Where a block opening a page keeps its space above (all probed in LibreOffice): Word's
// 2013 layout drops it after a paragraph's own page break but a section start, an older file
// keeps it. The value stays; a page break character's paragraph never has one.
const spaced = '<w:spacing w:before="480"/>';
const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>';
const body = `<w:p><w:r><w:t>first</w:t></w:r></w:p>`
  + `<w:p><w:pPr><w:pageBreakBefore/>${spaced}</w:pPr><w:r><w:t>own break</w:t></w:r></w:p>`
  + `<w:p><w:r><w:br w:type="page"/></w:r></w:p><w:p><w:pPr>${spaced}</w:pPr><w:r><w:t>after a break character</w:t></w:r></w:p>`;
const docx = (mode: string | null) => docxOf(body + sect, mode ? {
  settings: `<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="${mode}"/></w:compat>`,
} : {});
const spaces = (r: any): unknown[] => [r.spacingAtPageStart, ...(r.content.content as any[]).filter((n) => n.attrs?.breakBefore).map((n) => n.attrs?.spaceBefore ?? 0)];

describe('the space above a block opening a page', () => {
  it('stays in the text while the file\'s layout says where a page start shows it', () => {
    expect(spaces(importDocx(docx('15')))).toEqual(['sections', 24, 0]);
    expect(spaces(importDocx(docx('14')))).toEqual([true, 24, 0]);
    expect(spaces(importDocx(docx(null)))).toEqual([true, 24, 0]);
  });
  it('survives a save in both formats under each layout', async () => {
    const doc = importDocx(docx('15')).content as any;
    const at = [undefined, 'portrait', undefined, null, 'A4', undefined, undefined, 'max', false, undefined, undefined, false,
      undefined, undefined, undefined, false, false] as const;
    for (const mode of ['sections', true] as const) {
      expect(spaces(importOdt(await buildOdt(doc, ...at, mode)))).toEqual([mode, 24, 0]);
    }
    expect(spaces(importDocx(await buildDocx(doc, ...at, 'sections')))).toEqual(['sections', 24, 0]);
    // LibreOffice keeps it at a master page only, so a section start names one.
    const cut = { type: 'doc', content: ['one', 'two', 'three'].map((text, i) => ({ type: 'paragraph', attrs: i ? { breakBefore: 'page', sectionBreak: i === 2 } : {}, content: [{ type: 'text', text }] })) };
    const kept = importOdt(await buildOdt(cut as any, undefined, 'portrait', { sections: [EMPTY_HF_SET] } as any, ...at.slice(3) as any, 'sections')).content as any;
    expect(kept.content.map((n: any) => !!n.attrs?.sectionBreak)).toEqual([false, false, true]);
    // Without a set of its own it shows the last one's running zones, never its first page's.
    const zone = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
    const titled = { ...EMPTY_HF_SET, header: zone('run'), headerFirst: zone('title'), differentFirstPage: true };
    const hf = { ...titled, sections: [titled] } as any;
    for (const read of [importOdt(await buildOdt(cut as any, undefined, 'portrait', hf, ...at.slice(3) as any, 'sections')), importDocx(await buildDocx(cut as any, at[0], 'portrait', hf, ...at.slice(3) as any, 'sections'))]) {
      expect(read.hfSections.map((set: any) => set.differentFirstPage)).toEqual([true, false]);
    }
    // Nor that one's page number start, the side it opens on or a border its first page alone has.
    const sided = { ...titled, pageNumberStart: 7, startsOn: 'odd', border: { widthPt: 1, color: '#0000ff', paddingCm: 0.2, pages: 'first' } }, twice = { type: 'doc', content: [...(cut as any).content, ...(cut as any).content.slice(-1)] };
    const sides = { ...titled, sections: [titled, sided] } as any;
    for (const read of [importOdt(await buildOdt(twice as any, undefined, 'portrait', sides, ...at.slice(3) as any, 'sections')), importDocx(await buildDocx(twice as any, at[0], 'portrait', sides, ...at.slice(3) as any, 'sections'))]) {
      expect(read.hfSections.map((set: any) => [set.pageNumberStart ?? null, set.startsOn ?? null, !!set.border])).toEqual([[null, null, false], [7, 'odd', true], [null, null, false]]);
    }
    // One beginning mid-page stays a section of its own in ODT, with the running margins, not the first page's.
    const wide = { top: 2, bottom: 2, left: 3, right: 2 }, opener = { ...sided, margins: wide, marginsFirst: { ...wide, left: 5 } };
    const flowing = { ...twice, content: twice.content.map((n: any, i: number) => (i === 3 ? { ...n, attrs: { sectionBreak: true } } : n)) };
    const onPage = importOdt(await buildOdt(flowing as any, undefined, 'portrait', { ...titled, sections: [titled, opener] } as any, ...at.slice(3) as any, 'sections'));
    expect(onPage.hfSections.slice(1).map((set: any) => [set.margins?.left, set.marginsFirst?.left ?? null, !!set.differentFirstPage])).toEqual([[3, 5, true], [3, null, false]]);
    // RTF has no such switch: the value itself says it.
    const page = { widthCm: 21, heightCm: 29.7, margins: { top: 2, right: 2, bottom: 2, left: 2 } };
    const rtf = (mode: 'sections' | true) => rtfDocument(getSchema(fullExtensions).nodeFromJSON(doc), { ...page, spacingAtPageStart: mode }, { title: '' });
    expect(spaces(importRtf(strToU8(rtf(true))))).toEqual([true, 24, 0]);
    expect(spaces(importRtf(strToU8(rtf('sections'))))).toEqual([true, 0, 0]);
    // Without a page break the file says nothing of it, as LibreOffice's form reaches tabs too.
    const plain = await buildOdt({ type: 'doc', content: [{ type: 'paragraph' }] } as any, ...at, 'sections');
    expect(strFromU8(unzipSync(plain)['settings.xml'])).not.toContain('TabOverSpacing');
  });
});

// A document odf-kit mints no automatic style for carries `<office:automatic-styles/>`,
// self-closed — replacing the closing tag silently dropped every minted style there,
// so a manual page break exported as a plain paragraph.
describe('ODF page break export', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'one' }] },
      { type: 'paragraph', attrs: { breakBefore: 'page' }, content: [{ type: 'text', text: 'two' }] },
    ],
  };
  it('mints the break style even with no automatic styles section', async () => {
    const bytes = await buildOdt(doc as never, undefined, 'portrait');
    const content = strFromU8(unzipSync(bytes)['content.xml']);
    const name = /style:name="(PBK\d+)"[^>]*>\s*<style:paragraph-properties fo:break-before="page"/.exec(content)?.[1];
    expect(name).toBeTruthy();
    expect(content).toContain(`<text:p text:style-name="${name}">two`);
  });
});

// The break outlasts the blocks it stands before: cut, deleted or dragged from their start
// on, what follows them opens the page.
describe('blocks cut from a page\'s start on', () => {
  const p = (text: string, attrs: N = {}): N => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
  const table: N = { type: 'table', attrs: { breakBefore: 'page' }, content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('cell')] }] }] };
  const item = (text: string, attrs?: N): N => ({ type: 'listItem', content: [p(text, attrs)] });
  const openers = (ed: Editor) => {
    const out: string[] = [];
    ed.state.doc.descendants((n) => { if (n.attrs.breakBefore === 'page') out.push(n.textContent); });
    return out;
  };
  const at = (ed: Editor, text: string) => {
    let pos = -1;
    ed.state.doc.descendants((n, o) => { if (pos < 0 && n.isTextblock && n.textContent === text) pos = o + 1; });
    return pos;
  };
  const make = (...content: N[]) => new Editor({ extensions: fullExtensions, content: { type: 'doc', content } });
  const cut = (from: string, to: string) => (ed: Editor) => ed.chain().setTextSelection({ from: at(ed, from), to: at(ed, to) }).deleteSelection().run();
  const page = p('two', { breakBefore: 'page' });

  it.each<[string, N[], (ed: Editor) => unknown, string[]]>([
    ['a paragraph', [p('one'), page, p('three'), p('four')], cut('two', 'three'), ['three']],
    ['several', [p('one'), page, p('three'), p('four')], cut('two', 'four'), ['four']],
    ['a list item', [{ type: 'bulletList', content: [item('one'), item('two', { breakBefore: 'page' }), item('three')] }],
      (ed) => ed.commands.command(({ tr }) => { const $p = tr.doc.resolve(at(ed, 'two')); tr.delete($p.before(-1), $p.after(-1)); return true; }), ['three']],
    ['a table', [p('one'), table, p('three')], (ed) => { ed.commands.setTextSelection(at(ed, 'cell')); ed.commands.deleteTable(); }, ['three']],
    ['the next page kept', [p('one'), page, p('three', { breakBefore: 'page' })], cut('two', 'three'), ['three']],
    ['the break among them', [p('one'), p('two'), page, p('four')], cut('one', 'four'), []],
    ['moved with its break', [p('one'), page, p('three')], (ed) => ed.commands.command(({ tr }) => {
      const pos = at(ed, 'two') - 1, node = tr.doc.nodeAt(pos)!;
      tr.delete(pos, pos + node.nodeSize).insert(tr.doc.content.size, node);
      return true;
    }), ['two']],
  ])('%s', (_, content, act, expected) => {
    const ed = make(...content), before = openers(ed);
    act(ed);
    expect(openers(ed)).toEqual(expected);
    ed.commands.undo();
    expect(openers(ed)).toEqual(before);
    ed.destroy();
  });
});

// Backspace before a break (Delete from the block above) takes the break and leaves the
// two paragraphs apart; the section whose break went merges by Word's rule.
describe('removing a break', () => {
  const P2 = (text: string, attrs?: N): N => ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
  const make = async (...content: N[]) => new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: (await import('../../src/lib/editor/extensions')).extensions,
    content: { type: 'doc', content },
  });
  const press = (ed: Editor, key: string) =>
    ed.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const shape = (ed: Editor) => (ed.getJSON().content as N[]).map((n) => [n.content?.[0]?.text, n.attrs?.breakBefore ?? null, n.attrs?.sectionBreak ?? null]);

  it('Backspace and Delete remove the break without joining the paragraphs', async () => {
    for (const key of ['Backspace', 'Delete']) {
      const ed = await make(P2('one'), P2('two', { breakBefore: 'page', sectionBreak: true }));
      ed.commands.setTextSelection(key === 'Backspace' ? 6 : 4);
      press(ed, key);
      expect(shape(ed)).toEqual([['one', null, null], ['two', null, null]]);
      ed.destroy();
    }
  });

  // A blank page's or Ctrl+Enter's empty block: the text joins it after the break.
  it('Backspace into an empty block a break stands before keeps the break', async () => {
    const ed = await make(P2('one'), { type: 'paragraph', attrs: { breakBefore: 'page', sectionBreak: true } }, P2('two'));
    ed.commands.setTextSelection(8);
    press(ed, 'Backspace');
    expect(shape(ed)).toEqual([['one', null, null], ['two', 'page', true]]);
    ed.destroy();
  });

  it('reports the section whose break an edit took, not one that only changed', async () => {
    const { removedSections } = await import('../../src/lib/components/sectionSetup');
    const ed = await make(P2('one'), P2('two', { sectionBreak: true }), P2('three', { sectionBreak: true, breakBefore: 'page' }));
    const st = ed.state;
    expect(removedSections(st.tr.setNodeAttribute(10, 'breakBefore', null))).toEqual([]);
    expect(removedSections(st.tr.insertText('x', 2))).toEqual([]);
    expect(removedSections(st.tr.setNodeAttribute(10, 'sectionBreak', null))).toEqual([2]);
    expect(removedSections(st.tr.join(5))).toEqual([1]);
    expect(removedSections(st.tr.delete(2, 13))).toEqual([1, 2]);
    expect(removedSections(st.tr.replaceWith(0, st.doc.content.size, st.schema.nodes.paragraph.create()))).toEqual([]);
    ed.destroy();
  });

  it('counts the same sections for the cursor, the page setup and both files once an opener is in a list', async () => {
    const { removedSections, sectionAt, sectionCount } = await import('../../src/lib/components/sectionSetup');
    const { buildDocx } = await import('../../src/lib/export/docx');
    const ed = await make(P2('one'), P2('two', { sectionBreak: true }), P2('three'));
    // The opener becomes a list's first item: still section 1's opener, for every reader.
    ed.commands.setTextSelection(7);
    const before = ed.state;
    let wrap: N = null;
    ed.on('transaction', ({ transaction }) => { wrap ??= transaction; });
    ed.commands.toggleBulletList();
    expect(ed.getJSON().content?.[1].type).toBe('bulletList');
    expect(removedSections(wrap)).toEqual([]);
    expect(sectionCount(ed.state.doc)).toBe(sectionCount(before.doc));
    ed.commands.setTextSelection(ed.state.doc.content.size - 2);
    expect(sectionAt(ed.state)).toBe(1);
    const sets = [EMPTY_HF_SET, { ...EMPTY_HF_SET, margins: { top: 3, bottom: 3, left: 4, right: 4 } }];
    const hf = { header: null, footer: null, pageCount: 1, sections: sets };
    const m = { top: 2, bottom: 2, left: 2, right: 2 };
    for (const read of [importOdt(await buildOdt(ed.getJSON() as N, m, 'portrait', hf as never)), await importDocx(await buildDocx(ed.getJSON() as N, m, 'portrait', hf as never))]) {
      expect(sectionCount(ed.schema.nodeFromJSON(read.content))).toBe(2);
      expect(read.hfSections?.at(-1)?.margins?.left).toBeCloseTo(4, 1);
    }
    // A marker behind another item opens nothing, so it does not stay in the document.
    const item = (text: string, attrs?: N): N => ({ type: 'listItem', content: [P2(text, attrs)] });
    ed.commands.setContent({ type: 'doc', content: [P2('one'), { type: 'bulletList', content: [item('a'), item('b', { sectionBreak: true })] }] });
    ed.commands.insertContentAt(1, 'x');
    expect(JSON.stringify(ed.getJSON())).not.toContain('sectionBreak":true');
    expect(sectionCount(ed.state.doc)).toBe(1);
    ed.destroy();
  });

  it('gives the merged section the setup of the section after the break', async () => {
    const { mergeSection } = await import('../../src/lib/components/sectionSetup');
    const { EMPTY_HF_SET } = await import('../../src/lib/storage/headerFooter');
    const zone = (t: string): N => ({ type: 'doc', content: [P2(t)] });
    const none = { header: null, footer: null, headerFirst: null, footerFirst: null, headerEven: null, footerEven: null };
    const first = {
      margins: { top: 2, bottom: 2, left: 2, right: 2 }, distances: { header: 1.25, footer: 1.25 },
      differentFirstPage: false, differentOddEven: false, format: 'A4' as const, orientation: 'portrait' as const,
      vAlign: 'center' as const, frames: null, framesFirst: null,
      numbering: { start: 1, format: 'i' as const }, zones: { ...none, header: zone('h1') }, look: documentLook(),
    };
    const wide = { top: 2, bottom: 2, left: 4, right: 4 };
    const sets = [
      { ...EMPTY_HF_SET, header: zone('h1'), headerLinked: true, footerLinked: true, margins: wide, startsOn: 'odd' as const, pageNumberStart: 5, pageNumberFormat: '1' as const },
      { ...EMPTY_HF_SET, header: zone('h3'), orientation: 'landscape' as const },
    ];
    // Its vertical alignment comes along as well, at the top included.
    expect(mergeSection([{ ...sets[0], vAlign: 'bottom' }], first, 1).first.vAlign).toBe('bottom');
    expect(mergeSection(sets, first, 1).first.vAlign).toBeNull();
    // The break between sections 2 and 3: the merged one is landscape, shows section 3's
    // header and still opens on an odd page.
    const late = mergeSection(sets, first, 2);
    expect(late.sections).toHaveLength(1);
    expect(late.sections[0]).toMatchObject({ orientation: 'landscape', header: zone('h3'), startsOn: 'odd', margins: null });
    expect(late.first).toBe(first);
    // The break after the first section: the document takes section 2's margins and keeps
    // its header (section 2 was linked); section 3 keeps the margins it showed.
    const early = mergeSection(sets, first, 1);
    expect(early.first).toMatchObject({ margins: wide, orientation: 'portrait', zones: { header: zone('h1') } });
    expect(early.sections).toHaveLength(1);
    expect(early.sections[0]).toMatchObject({ orientation: 'landscape', margins: first.margins });
    // Its page numbers too; section 3 counted in the document's format and keeps it.
    expect(early.first.numbering).toEqual({ start: 5, format: '1' });
    expect(early.sections[0].pageNumberFormat).toBe('i');
  });

  it('undoes a deleted section break in one step, page setup and zones included', async () => {
    const { SectionMerge } = await import('../../src/lib/editor/extensions/sectionMerge');
    const { StateStep, watchState } = await import('../../src/lib/editor/extensions/stateHistory');
    const { isUndoRedo } = await import('../../src/lib/editor/undo');
    const store = { sections: 2, zone: 'h2' };
    let ed: Editor | null = null;
    watchState('layout', () => ed, () => ({ sections: store.sections }), (to) => { store.sections = to.sections as number; });
    ed = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...(await import('../../src/lib/editor/extensions')).extensions, SectionMerge.configure({ onRemoved: (gone) => {
        store.sections -= gone.length;
        const was = store.zone;
        store.zone = '';
        return [new StateStep('hf:1:header', was, null)];
      } })],
      content: { type: 'doc', content: [P2('one'), P2('two', { sectionBreak: true })] },
    });
    ed.on('transaction', ({ transaction }) => {
      if (!isUndoRedo(transaction)) return;
      for (const st of transaction.steps) if (st instanceof StateStep && st.id === 'hf:1:header') store.zone = (st.to as string) ?? '';
    });
    const before = ed.getJSON();
    ed.commands.setTextSelection(6);
    press(ed, 'Backspace');
    expect(store).toEqual({ sections: 1, zone: '' });
    ed.commands.undo();
    expect(ed.getJSON()).toEqual(before);
    expect(store).toEqual({ sections: 2, zone: 'h2' });
    ed.commands.redo();
    expect(store).toEqual({ sections: 1, zone: '' });
    ed.destroy();
  });
});

// A column break: the same attr with the value 'column', inside a columns section and
// in the body, where it opens a page.
describe('column break', () => {
  const p = (text: string, breakBefore?: string): N => ({ type: 'paragraph', ...(breakBefore ? { attrs: { breakBefore } } : {}), content: [{ type: 'text', text }] });
  const source = { type: 'doc', content: [
    p('lead'),
    { type: 'columns', attrs: { count: 2, gapCm: 0.5 }, content: [p('left'), p('right', 'column'), p('more')] },
    p('between'),
    p('alone', 'column'),
  ] };
  const kinds = (doc: N): Record<string, string | null> => {
    const out: Record<string, string | null> = {};
    const walk = (n: N) => {
      if (n.type === 'paragraph' && n.content?.length) out[n.content.map((c: N) => c.text ?? '').join('')] = n.attrs?.breakBefore ?? null;
      else (n.content ?? []).forEach(walk);
    };
    walk(doc);
    return out;
  };
  const want = { lead: null, left: null, right: 'column', more: null, between: null, alone: 'column' };

  it('survives both formats, in a columns section and outside one', async () => {
    const { buildDocx } = await import('../../src/lib/export/docx');
    expect(kinds(importOdt(await buildOdt(source as never)).content)).toEqual(want);
    expect(kinds(importDocx(await buildDocx(source as never)).content)).toEqual(want);
  });

  it('keeps a section\'s column count and the line between its columns in both formats', async () => {
    const { buildDocx } = await import('../../src/lib/export/docx');
    const cols = (attrs: N, text: string): N => ({ type: 'columns', attrs, content: [p(text)] });
    // Two sections of one count that differ only in the line stay two sections.
    const doc = { type: 'doc', content: [
      cols({ count: 5, gapCm: 0.5, separator: true }, 'lined'),
      cols({ count: 5, gapCm: 0.5 }, 'plain'),
      p('after'),
      cols({ count: 12, gapCm: 0.5 }, 'many'),
    ] };
    const seen = (doc: N) => (doc.content as N[]).filter((n) => n.type === 'columns').map((n) => [n.attrs.count, !!n.attrs.separator, n.content[0].content[0].text]);
    const want = [[5, true, 'lined'], [5, false, 'plain'], [8, false, 'many']];
    expect(seen(importOdt(await buildOdt(doc as never)).content)).toEqual(want);
    expect(seen((await importDocx(await buildDocx(doc as never))).content)).toEqual(want);
  });

  it('reads a break ending a paragraph onto the next one', () => {
    const body = '<w:p><w:r><w:t>one</w:t></w:r><w:r><w:br w:type="column"/></w:r></w:p><w:p><w:r><w:t>two</w:t></w:r></w:p>'
      + '<w:p><w:r><w:t>three</w:t><w:br w:type="column"/><w:t>four</w:t></w:r></w:p>';
    expect(kinds(importDocx(docxOf(body)).content)).toEqual({ one: null, two: 'column', three: null, four: 'column' });
  });

  it('is set at the cursor and not handed on by Enter', () => {
    const editor = makeEditor();
    editor.commands.setTextSelection(3);
    expect(editor.commands.insertColumnBreak()).toBe(true);
    expect(breaks(editor)).toEqual([null, 'column', 'page']);
    editor.commands.setTextSelection(6);
    editor.commands.splitBlock();
    expect(breaks(editor)).toEqual([null, 'column', null, 'page']);
    editor.destroy();
  });

  it('stands in a columns section beside a page break, which a list there takes too', () => {
    const editor = new Editor({ extensions: fullExtensions, content: { type: 'doc', content: [
      { type: 'columns', attrs: { count: 2, gapCm: 0.5 }, content: [p('left'), p('right'),
        { type: 'bulletList', content: [{ type: 'listItem', content: [p('item')] }] }] }] } });
    const kinds = () => (editor.getJSON().content as N[])[0].content.map((b: N) => b.attrs?.breakBefore ?? null);
    editor.commands.setTextSelection(4);
    expect(editor.commands.insertColumnBreak()).toBe(true);
    expect(editor.commands.insertPageBreak()).toBe(true);
    expect(kinds()).toContain('page');
    let item = 0;
    editor.state.doc.descendants((n, pos) => { if (n.type.name === 'listItem') item = pos + 3; });
    editor.commands.setTextSelection(item);
    expect(editor.can().insertPageBreak()).toBe(true);
    editor.destroy();
  });
});

describe('a table on a new page', () => {
  const p: N = { type: 'paragraph', content: [{ type: 'text', text: 'x' }] };
  const table = (block: N, attrs?: N): N => ({ type: 'table', attrs, content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [block] }] }] });
  const list = (block: N): N => ({ type: 'bulletList', content: [{ type: 'listItem', content: [block] }] });
  it.each([['a paragraph', p], ['a list', list(p)], ['a list in a list', list(list(p))], ['a table', table(p)], ['a list in a table', table(list(p))]])(
    'stays there when its first cell opens with %s', async (_name, first) => {
      const held = { type: 'doc', content: [p, table(first, { breakBefore: 'page' }), p] };
      for (const back of [importOdt(await buildOdt(held)), importDocx(await buildDocx(held))]) {
        const blocks = (back.content as N).content as N[];
        expect(blocks.map((b) => [b.type, b.attrs?.breakBefore ?? null])).toEqual([['paragraph', null], ['table', 'page'], ['paragraph', null]]);
        expect(JSON.stringify(blocks[1].content)).not.toContain('"breakBefore":"page"');
      }
    });
});

describe('blocks put in place of an empty one a break stands before', () => {
  const doc = (attrs: object) => ({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'one' }] }, { type: 'paragraph', attrs }, { type: 'paragraph' },
  ] });
  const put: [string, (e: Editor) => boolean][] = [
    ['a table', (e) => e.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: false })],
    ['paragraphs', (e) => e.commands.insertContent([{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'y' }] }])],
  ];
  it.each(put)('%s keep the break and the section, and one undo takes them back', (_name, insert) => {
    const removed: number[][] = [];
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: [...fullExtensions, SectionMerge.configure({ onRemoved: (gone) => { removed.push(gone); return []; } })],
      content: doc({ breakBefore: 'page', sectionBreak: true }),
    });
    const before = editor.getJSON();
    editor.commands.setTextSelection(6);
    expect(insert(editor)).toBe(true);
    expect(editor.state.doc.child(1).attrs).toMatchObject({ breakBefore: 'page', sectionBreak: true });
    expect(removed).toEqual([]);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    editor.commands.redo();
    expect(editor.state.doc.child(1).attrs).toMatchObject({ breakBefore: 'page', sectionBreak: true });
    editor.destroy();
  });
});

describe('blocks put ahead of one a break stands before', () => {
  const section = { breakBefore: 'page', sectionBreak: true };
  const text = (t: string, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text: t }] });
  const put: [string, (e: Editor) => boolean][] = [
    ['a caption above', (e) => e.commands.insertCaption({ category: 'table', label: 'Table', separator: ': ', text: 'x', above: true })],
    ['an index at the start', (e) => e.commands.setTableOfContents()],
  ];
  it.each(put)('%s opens the section itself', (_name, insert) => {
    const removed: number[][] = [];
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: [...fullExtensions, SectionMerge.configure({ onRemoved: (gone) => { removed.push(gone); return []; } })],
      content: { type: 'doc', content: [text('one'), text('two', section), text('three')] },
    });
    const before = editor.getJSON();
    editor.commands.setTextSelection(6);
    expect(insert(editor)).toBe(true);
    expect(editor.state.doc.child(1).attrs).toMatchObject(section);
    expect(editor.state.doc.child(2).attrs).toMatchObject({ breakBefore: null, sectionBreak: null });
    expect(removed).toEqual([]);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    editor.destroy();
  });

  it('leaves the caret below a new index, on its page, so a second one follows it', () => {
    const editor = new Editor({
      element: document.createElement('div'), extensions: fullExtensions,
      content: { type: 'doc', content: [text('one'), { type: 'paragraph' }, text('two', section)] },
    });
    editor.commands.setTextSelection(6);
    editor.commands.setTableOfContents();
    editor.commands.setTableOfContents('figures');
    editor.commands.insertContent('typed');
    expect(editor.state.doc.content.content.map((n) => n.attrs.index ?? n.textContent)).toEqual(['one', 'toc', 'figures', 'typed', 'two']);
    editor.destroy();
  });

  it('columns from a bare caret stay in its section', () => {
    for (const [caret, wrapped] of [[2, 0], [14, 1]]) {
      const editor = new Editor({
        element: document.createElement('div'), extensions: fullExtensions,
        content: { type: 'doc', content: [text('one'), text('two'), text('three', section), text('four')] },
      });
      editor.commands.setTextSelection(caret);
      editor.commands.setColumns(2);
      const at = editor.state.doc.content.content.findIndex((n) => n.type.name === 'columns');
      expect(at).toBe(wrapped ? 2 : 0);
      expect(editor.state.doc.child(at).textContent).toBe(wrapped ? 'threefour' : 'onetwo');
      let sections = 0;
      editor.state.doc.descendants((n) => { if (n.attrs.sectionBreak) sections++; });
      expect(sections).toBe(1);
      editor.commands.setColumns(3);
      editor.commands.setColumns(1);
      expect(editor.state.doc.content.content.filter((n) => n.type.name === 'columns')).toEqual([]);
      editor.destroy();
    }
  });
});
