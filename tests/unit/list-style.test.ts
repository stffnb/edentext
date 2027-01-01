// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect, afterEach } from 'vitest';
import * as Y from 'yjs';
import { Editor, getSchema } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import ListItem from '@tiptap/extension-list-item';
import type { Node as PmNode } from '@tiptap/pm/model';
import { OrderedList } from '../../src/lib/editor/extensions/orderedList';
import { extensions as fullExtensions } from '../../src/lib/editor/extensions';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { listNumberAt, numberingAt, setNumberingValue } from '../../src/lib/editor/extensions/listStyle';
import { attachYjsUndo } from '../../src/lib/editor/undoYjs';
import { numberFormatAt, setNumberFormat } from '../../src/lib/editor/numberingValue';
import { rtfDocument } from '../../src/lib/export/rtf';
import { importRtf } from '../../src/lib/import/rtf';
import { htmlDocument, markdown, plainText, textFile, type HtmlLook } from '../../src/lib/export/textExport';
import { textFileContent } from '../../src/lib/import/textFormats';
import { listStart, readStoredLists, storedListJson, type OrderedListType } from '../../src/lib/utils/orderedListTypes';
import { buildDocx } from '../../src/lib/export/docx';
import { docxOf } from '../docxFixture';
import { buildOdt } from '../../src/lib/export/odt';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { decimalOutline } from '../../src/lib/styles/outlineNumbering';
import { BulletList } from '../../src/lib/editor/extensions/bulletList';
import { Indent } from '../../src/lib/editor/extensions/indent';
import {
  builtinListStyles, effectiveListLevel, listLevelMarker, listStyleMarginCm, listStyleOverridden,
  MAX_LIST_LEVELS, type ListStyle,
} from '../../src/lib/styles/listStyles';

const style: ListStyle = {
  name: 'Test',
  levels: [
    { kind: 'number', numType: 'upper-roman-paren', markerAlign: 'right', indentCm: 0.5 },
    { kind: 'bullet', bulletChar: '✓' },
    { kind: 'number', numType: 'lower-alpha', startAt: 3 },
  ],
};

describe('effectiveListLevel (attr ?? style level ?? cycle default)', () => {
  it('takes the style level where the node has no attr', () => {
    const eff = effectiveListLevel({}, true, style, 1);
    expect(eff.listStyleType).toBe('upper-roman-paren');
    expect(eff.markerAlign).toBe('right');
    expect(eff.indent).toBe(0.5);
  });

  it('lets a node attr override its level', () => {
    const eff = effectiveListLevel({ listStyleType: 'decimal', indent: 1 }, true, style, 1);
    expect(eff.listStyleType).toBe('decimal');
    expect(eff.indent).toBe(1);
    expect(eff.markerAlign).toBe('right'); // untouched channel still comes from the style
  });

  it('the level kind wins over the node species (a number level numbers a <ul>)', () => {
    expect(effectiveListLevel({}, false, style, 2).bulletChar).toBe('✓');
    // An ordered node over the bullet level renders that bullet, not a numbering.
    const overBullet = effectiveListLevel({}, true, style, 2);
    expect(overBullet.kind).toBe('bullet');
    expect(overBullet.bulletChar).toBe('✓');
    expect(overBullet.listStyleType).toBeNull();
    // A bullet node over a number level renders the numbering — start value included.
    const overNumber = effectiveListLevel({}, false, style, 1);
    expect(overNumber.kind).toBe('number');
    expect(overNumber.listStyleType).toBe('upper-roman-paren');
    expect(overNumber.bulletChar).toBeNull();
    expect(effectiveListLevel({}, false, style, 3).startAt).toBe(3);
  });

  it('a sparse level still names its marker, as the manager preview shows it', () => {
    const sparse: ListStyle = { name: 'S', levels: [{ kind: 'bullet' }, { kind: 'number' }] };
    expect(effectiveListLevel({}, false, sparse, 1).bulletChar).toBe('•');
    expect(effectiveListLevel({}, true, sparse, 2).listStyleType).toBe('decimal');
  });

  it('a node marker attr keeps its own species over the level', () => {
    expect(effectiveListLevel({ bulletChar: '❖' }, false, style, 1)).toMatchObject({ kind: 'bullet', bulletChar: '❖' });
    expect(effectiveListLevel({ listStyleType: 'decimal' }, true, style, 2)).toMatchObject({ kind: 'number', listStyleType: 'decimal' });
  });

  it('falls back to the cycle default past the defined levels and without a style', () => {
    expect(effectiveListLevel({}, true, style, 5).listStyleType).toBeNull();
    expect(effectiveListLevel({}, true, null, 1).listStyleType).toBeNull();
  });

  it('a multilevel style renders the chain on every ordered level', () => {
    const ml: ListStyle = { name: 'ML', multilevel: true, levels: [{ kind: 'number', numType: 'decimal' }] };
    expect(effectiveListLevel({}, true, ml, 1).listStyleType).toBe('multilevel');
    expect(effectiveListLevel({}, true, ml, 3).listStyleType).toBe('multilevel');
  });

  it('carries the level start value for the matching kind', () => {
    expect(effectiveListLevel({}, true, style, 3).startAt).toBe(3);
    expect(effectiveListLevel({}, false, style, 2).startAt).toBeNull();
  });
});

// A level's own label text around its number ("Step 3:") lives in the registry and
// survives both formats; a node's own affixes override it as a pair.
describe('a named list style\'s label text', () => {
  const steps: ListStyle = { name: 'Steps', levels: [{ kind: 'number', numType: 'decimal', numPrefix: 'Step ', numSuffix: ':', startAt: 3 }] };
  it('resolves through effectiveListLevel', () => {
    expect(effectiveListLevel({}, true, steps, 1)).toMatchObject({ numPrefix: 'Step ', numSuffix: ':' });
    expect(effectiveListLevel({ numPrefix: '(' }, true, steps, 1)).toMatchObject({ numPrefix: '(', numSuffix: null });
    expect(listStyleOverridden({ type: 'orderedList', attrs: { listStyleName: 'Steps', numSuffix: ')' } })).toBe(true);
  });
  it('shows in the previews and pickers', () => {
    expect(listLevelMarker(steps, 1)).toBe('Step 3:');
    expect(listLevelMarker({ name: 'P', levels: [{ kind: 'number', numType: 'decimal', numPrefix: '(' }] }, 1)).toBe('(1.');
  });
  it.each([['odt', buildOdt, importOdt], ['docx', buildDocx, importDocx]] as const)('round-trips through %s', async (_f, build, read) => {
    const sheet = builtinStyleSheet();
    sheet.list.Steps = steps;
    const doc = { type: 'doc', content: [{ type: 'orderedList', attrs: { listStyleName: 'Steps' },
      content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }] }] }] };
    const res = (read as (b: Uint8Array) => { content: { content?: { attrs?: Record<string, unknown> }[] }; styles: { list: Record<string, ListStyle> } })(
      await (build as (...a: unknown[]) => Promise<Uint8Array>)(doc, undefined, 'portrait', undefined, null, 'A4', sheet));
    const name = res.content.content?.[0]?.attrs?.listStyleName as string;
    const level = res.styles.list[name]?.levels[0];
    expect(level).toMatchObject({ numPrefix: 'Step ', numSuffix: ':' });
    expect(effectiveListLevel(res.content.content?.[0]?.attrs, true, res.styles.list[name], 1).startAt ?? res.content.content?.[0]?.attrs?.start).toBe(3);
  });
});

describe('a named list style through both formats', () => {
  const sheet = builtinStyleSheet();
  sheet.list.Named = { name: 'Named', multilevel: true, levels: [{ kind: 'number', startAt: 3 }, { kind: 'number' }] };
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const li = (...content: object[]) => ({ type: 'listItem', content });
  const ol = (attrs: object, ...content: object[]) => ({ type: 'orderedList', attrs, content });
  const named = { listStyleName: 'Named' };
  it.each<[string, object[]]>([
    ['a sub-list with a start of its own', [ol(named, li(p('a'), ol({ start: 4 }, li(p('b')))), li(p('c'), ol({}, li(p('d')))), li(p('e')))]],
    ['a second sub-list in an item', [ol(named, li(p('a'), ol({}, li(p('b'))), p('more'), ol({}, li(p('c')))))]],
    ['a list opening with a sub-list', [ol({ ...named, start: 5 }, li(ol({ start: 2 }, li(p('a')))))]],
    ['lists in text boxes', [{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 300, height: 150 }, content: [ol({ ...named, start: 7 }, li(p('a'), ol({ start: 2 }, li(p('b')))), li(p('c')))] }] }]],
  ])('%s', async (_name, content) => {
    const lists = (n: { type?: string; attrs?: Record<string, unknown>; content?: object[] }): unknown[] => [
      ...(/List$/.test(n.type ?? '') ? [[n.attrs?.listStyleName ?? null, n.attrs?.start ?? null, n.content!.length]] : []), ...(n.content ?? []).flatMap(lists)];
    const doc = { type: 'doc', content };
    for (const [build, read] of [[buildDocx, importDocx], [buildOdt, importOdt]] as [typeof buildDocx, typeof importDocx][]) {
      let res = { content: doc, styles: sheet } as unknown as ReturnType<typeof importDocx>;
      for (let i = 0; i < 2; i++) {
        res = read(await build(res.content as typeof doc, undefined, 'portrait', undefined, undefined, 'A4', res.styles));
        expect(lists(res.content as object)).toEqual(lists(doc));
      }
    }
  });
});

describe('a list\'s own start beside its style\'s', () => {
  // A style starting at 3: one list inherits it, one restarts at 1, one at 5.
  const sheet = builtinStyleSheet();
  sheet.list.From3 = { name: 'From3', levels: [{ kind: 'number', numType: 'decimal', startAt: 3 }] };
  const list = (start: number | null, text: string) => ({ type: 'orderedList', attrs: { listStyleName: 'From3', start },
    content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }] });
  const doc = { type: 'doc', content: [list(null, 'a'), { type: 'paragraph' }, list(1, 'b'), { type: 'paragraph' }, list(5, 'c')] };
  const schema = getSchema(fullExtensions);
  type Res = { content: { content?: { type: string; attrs?: Record<string, unknown> }[] }; styles?: { list?: Record<string, ListStyle> } };
  const shown = (res: Res) => (res.content.content ?? []).filter((n) => n.type === 'orderedList').map((n) =>
    listStart(n.attrs?.start, effectiveListLevel(n.attrs ?? {}, true, res.styles?.list?.[n.attrs?.listStyleName as string] ?? null, 1).startAt));
  const look: HtmlLook = { vars: () => null, body: { fontFamily: 'Liberation Serif', fontSize: '12pt' }, headings: {}, sheet };
  const page = { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } };
  const utf8 = (s: string) => new TextEncoder().encode(s);
  const build = (b: unknown) => (b as (...a: unknown[]) => Promise<Uint8Array>)(doc, undefined, 'portrait', undefined, null, 'A4', sheet);
  it.each([
    ['odt', async () => importOdt(await build(buildOdt)) as unknown as Res],
    ['docx', async () => importDocx(await build(buildDocx)) as unknown as Res],
    ['rtf', async () => importRtf(utf8(rtfDocument(schema.nodeFromJSON(doc), page, { title: 'T' }, sheet))) as unknown as Res],
    ['html', async () => ({ content: textFileContent(utf8(htmlDocument(schema.nodeFromJSON(doc), look, { title: 'T', lang: 'en', rtl: false })), 'html', schema) }) as unknown as Res],
    ['md', async () => ({ content: textFileContent(utf8(markdown(schema.nodeFromJSON(doc).content, sheet)), 'markdown', schema) }) as unknown as Res],
  ])('round-trips through %s, an explicit 1 included', async (_f, trip) => {
    expect(shown({ content: doc, styles: { list: sheet.list } } as Res)).toEqual([3, 1, 5]);
    expect(shown(await trip())).toEqual([3, 1, 5]);
  });
  it.each([['odt', buildOdt, importOdt], ['docx', buildDocx, importDocx]] as const)('counts on from the style\'s start through %s', async (_f, write, read) => {
    const two = (n: number, text: string) => Array.from({ length: n }, () => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }));
    const on = { type: 'doc', content: [{ type: 'orderedList', attrs: { listStyleName: 'From3' }, content: two(2, 'a') }, { type: 'paragraph' },
      { type: 'orderedList', attrs: { listStyleName: 'From3', start: 5, continueNumbering: true }, content: two(1, 'b') }] };
    const res = (read as (b: Uint8Array) => Res)(await (write as (...a: unknown[]) => Promise<Uint8Array>)(on, undefined, 'portrait', undefined, null, 'A4', sheet));
    const lists = (res.content.content ?? []).filter((n) => n.type === 'orderedList');
    expect(shown(res)).toEqual([3, 5]);
    expect(lists[1].attrs?.continueNumbering).toBe(true);
  });
  it('leads each item of the plain text with the label the page shows', () => {
    const labelled = builtinStyleSheet();
    labelled.list.Steps = { name: 'Steps', levels: [{ kind: 'number', numType: 'decimal', numPrefix: 'Step ', numSuffix: ':', startAt: 3 }] };
    const sub = { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'inner' }] }] }] };
    const two = { type: 'doc', content: [{ type: 'orderedList', attrs: { listStyleName: 'Steps' }, content: [
      { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }, sub] },
      { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'two' }] }] }] }] };
    expect(plainText(schema.nodeFromJSON(doc).content, sheet).split('\n').filter(Boolean)).toEqual(['3.\ta', '1.\tb', '5.\tc']);
    expect(plainText(schema.nodeFromJSON(two).content, labelled).split('\n')).toEqual(['Step 3:\tone', '\ta.\tinner', 'Step 4:\ttwo']);
  });
  it('writes a chain and a level without a number as the page shows them, and reads them back from RTF', () => {
    const list = (attrs: Record<string, unknown>, text: string, ...more: object[]) => ({ type: 'orderedList', attrs, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }, ...more] }] });
    const named = builtinStyleSheet();
    named.list.Sec = { name: 'Sec', multilevel: true, levels: [{ kind: 'number', numType: 'none', numPrefix: 'Sec' }, { kind: 'number' }] };
    const labels = schema.nodeFromJSON({ type: 'doc', content: [
      list({ listStyleType: 'multilevel', chainTop: 'none', numPrefix: 'Article' }, 'a', list({ numSuffix: '' }, 'b', list({ listStyleType: 'none', numPrefix: 'Item' }, 'c', list({}, 'd')))), { type: 'paragraph' },
      list({ listStyleType: 'none' }, 'e', list({ listStyleType: 'none', numPrefix: 'Note:' }, 'f')), { type: 'paragraph' },
      list({ listStyleType: 'decimal-paren' }, 'g', list({}, 'h')), { type: 'paragraph' },
      list({ listStyleName: 'Sec' }, 'i', list({}, 'j'))] });
    const shownLabels = 'Article\ta|\t1.1\tb|\t\tItem\tc|\t\t\t1.1.1.1.\td||\te|\tNote:\tf||1)\tg|\ta)\th||Sec\ti|\t1.1.\tj';
    expect(plainText(labels.content, named).split('\n').join('|')).toBe(shownLabels);
    const html = new DOMParser().parseFromString(htmlDocument(labels, { ...look, sheet: named }, { title: 'T', lang: 'en', rtl: false }), 'text/html');
    expect(html.querySelectorAll('li')[2].getAttribute('style')).toContain('list-style-type: "Item "');
    expect(markdown(labels.content, named)).toContain('- Article a\n  1. b\n     - Item c\n');
    const back = importRtf(utf8(rtfDocument(labels, page, { title: 'T' }, named)));
    expect(plainText(schema.nodeFromJSON(back.content).content, named).trimEnd().split('\n').join('|')).toBe(shownLabels);
  });
  it('counts a list on through the cells of a table, in both formats', async () => {
    const numbering = [1, 2].map((n) => `<w:abstractNum w:abstractNumId="${n}"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>`).join('')
      + [1, 2].map((n) => `<w:num w:numId="${n}"><w:abstractNumId w:val="${n}"/></w:num>`).join('');
    const cell = (text: string, num: number) => `<w:tc><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${num}"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
    const table = (...rows: string[]) => `<w:tbl><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid>${rows.map((r) => `<w:tr>${r}</w:tr>`).join('')}</w:tbl><w:p/>`;
    // Two columns counting apart in one look keep their numbers.
    const apart = importDocx(docxOf(table(cell('a', 1) + cell('x', 2), cell('b', 1) + cell('y', 2)), { numbering }));
    const starts = (content: object) => {
      const out: number[] = [];
      schema.nodeFromJSON(content).descendants((n) => { if (n.type.name === 'orderedList') out.push(listStart(n.attrs.start)); });
      return out;
    };
    expect(starts(apart.content)).toEqual([1, 1, 2, 2]);
    const read = importDocx(docxOf(table(cell('a', 1), cell('b', 1), cell('c', 1)), { numbering }));
    for (const [write, back] of [[null, null], [buildOdt, importOdt], [buildDocx, importDocx]] as const) {
      const { content } = write ? back!(await write(read.content as never, undefined, undefined, undefined, null, undefined, read.styles)) : read;
      const editor = new Editor({ element: document.createElement('div'), extensions: fullExtensions, content });
      expect(starts(editor.getJSON())).toEqual([1, 2, 3]);
      let at = 0;
      editor.state.doc.descendants((n, pos) => { if (n.text === 'a') at = pos + 1; });
      editor.chain().setTextSelection(at).splitListItem('listItem').run();
      expect(starts(editor.getJSON())).toEqual([1, 3, 4]);
      editor.commands.undo();
      editor.chain().setTextSelection(at).deleteRow().run();
      expect(starts(editor.getJSON())).toEqual([1, 2]);
      editor.commands.undo();
      // The part below a split keeps its numbers, and counts on from them.
      editor.state.doc.descendants((n, pos) => { if (n.text === 'b') at = pos + 1; });
      editor.chain().setTextSelection(at).splitTable().run();
      expect(starts(editor.getJSON())).toEqual([1, 2, 3]);
      editor.state.doc.descendants((n, pos) => { if (n.text === 'b') at = pos + 1; });
      editor.chain().setTextSelection(at).splitListItem('listItem').run();
      expect(starts(editor.getJSON())).toEqual([1, 2, 4]);
      editor.destroy();
    }
  });
  it('gives RTF and text each sub-list its own label and start, and headings their number', () => {
    const p = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
    const li = (...content: object[]) => ({ type: 'listItem', content });
    const ol = (attrs: Record<string, unknown>, ...content: object[]) => ({ type: 'orderedList', attrs, content });
    const h = (t: string, level: number) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: t }] });
    const node = schema.nodeFromJSON({ type: 'doc', content: [h('A', 1), h('B', 2), h('C', 1),
      ol({ listStyleType: 'multilevel' }, li(p('a'), ol({}, li(p('b')))), li(p('c'), ol({ start: 5 }, li(p('d')), li(p('e')))), li(p('f'), ol({ listStyleType: 'upper-roman', numPrefix: '(', numSuffix: ')' }, li(p('g')))), li(p('h'))), p('x')] });
    const own = { ...builtinStyleSheet(), outline: decimalOutline() };
    const want = '1 A|1.1 B|2 C|1.\ta|\t1.1.\tb|2.\tc|\t2.5.\td|\t2.6.\te|3.\tf|\t(I)\tg|4.\th|x';
    const back = importRtf(utf8(rtfDocument(node, page, { title: 'T' }, own)));
    expect(textFile(node.content, own).trimEnd().split('\n').join('|')).toBe(want);
    expect(textFile(schema.nodeFromJSON(back.content).content, back.styles).trimEnd().split('\n').join('|')).toBe(want);
  });
  it('counts a chain on past paragraphs and keeps its label text, in every format', async () => {
    const p = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
    const list = (attrs: Record<string, unknown>, ...items: object[][]) => ({ type: 'orderedList', attrs, content: items.map((content) => ({ type: 'listItem', content })) });
    const own = { ...builtinStyleSheet() };
    own.list = { ...own.list, Num: { name: 'Num', multilevel: true, levels: [{ kind: 'number', numType: 'decimal' }, { kind: 'number', numType: 'decimal', numSuffix: '' }] } };
    const on = { listStyleName: 'Num', continueNumbering: true };
    const doc = { type: 'doc', content: [list({ listStyleName: 'Num' }, [p('a')]), p('x'), list({ ...on, start: 2 }, [list({}, [p('b')])]), p('x'), list({ ...on, start: 2 }, [list({}, [p('c')])], [p('d')]), p('x')] };
    const node = schema.nodeFromJSON(doc);
    const text = (d: object, sheet = own) => plainText(schema.nodeFromJSON(d).content, sheet).trimEnd().split('\n').join('|');
    const want = '1.\ta|x|\t1.1\tb|x|\t1.2\tc|2.\td|x';
    expect(text(doc)).toBe(want);
    expect(text(importRtf(utf8(rtfDocument(node, page, { title: 'T' }, own))).content)).toBe(want);
    for (const [write, read] of [[buildOdt, importOdt], [buildDocx, importDocx]] as const) {
      const back = read(await write(doc as never, undefined, undefined, undefined, null, undefined, own));
      expect(text(back.content, back.styles)).toBe(want);
    }

    // Sub-lists naming the chain themselves are members of it too.
    const m = { listStyleType: 'multilevel' }, more = { ...m, start: 2, continueNumbering: true };
    const named = { type: 'doc', content: [list(m, [p('a')]), p('x'), list(more, [list(m, [p('b')])]), p('x'), list(more, [list(m, [p('c')])], [p('d')])] };
    for (const [write, read] of [[buildOdt, importOdt], [buildDocx, importDocx]] as const) {
      expect(text(read(await write(named as never)).content)).toBe('1.\ta|x|\t1.1.\tb|x|\t1.2.\tc|2.\td');
    }
  });
  it('takes a numbering or a number format over a level without a number and over a list style', () => {
    const sheet = builtinStyleSheet();
    sheet.list.Flat = { name: 'Flat', levels: [{ kind: 'number', numType: 'none', numPrefix: 'Flat' }] };
    sheet.list.Paren = { name: 'Paren', levels: [{ kind: 'number', numType: 'upper-alpha', numPrefix: '(', numSuffix: ')' }] };
    const label = (attrs: Record<string, unknown>, act: (ed: Editor) => void) => {
      const ed = new Editor({ extensions: fullExtensions, content: { type: 'doc', content: [{ type: 'orderedList', attrs, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }] }, { type: 'paragraph', content: [{ type: 'text', text: 'y' }] }] } });
      try {
        ed.commands.setTextSelection(3);
        const was = numberFormatAt(ed.state, sheet);
        act(ed);
        return [was, plainText(ed.state.doc.content, sheet).split('\t')[0]];
      } finally { ed.destroy(); }
    };
    const format = (f: string) => (ed: Editor) => { const tr = setNumberFormat(ed.state, f, sheet); if (tr) ed.view.dispatch(tr); };
    const decimal = (ed: Editor) => { ed.commands.setOrderedListType('decimal'); };
    for (const [attrs, was, item] of [
      [{ listStyleType: 'none', numPrefix: 'Note:' }, 'Note:', 'Item'], [{ listStyleType: 'multilevel', chainTop: 'none', numPrefix: 'Article' }, 'Article', 'Item'],
      [{ listStyleName: 'Flat' }, 'Flat', 'Item'], [{ listStyleName: 'Paren' }, '(#)', '(A)'],
    ] as const) {
      const n = was === '(#)' ? 'A' : '1';
      expect([label(attrs, decimal), label(attrs, format('Item')), label(attrs, format('<#>')), label(attrs, format('#.'))])
        .toEqual([[was, '1.'], [was, item], [was, `<${n}>`], [was, `${n}.`]]);
    }
  });
  it('shows on the page and in Set Numbering Value as the export writes it', () => {
    const ed = new Editor({ extensions: fullExtensions, content: doc });
    try {
      const starts: string[] = [];
      ed.state.doc.forEach((n, pos) => { if (n.type.name === 'orderedList') starts.push(listNumberAt(ed.state.doc, pos + 3, sheet)!.parts[0]); });
      expect(starts).toEqual(['3', '1', '5']);
      ed.commands.setTextSelection(3);
      expect(numberingAt(ed.state, sheet)?.value).toBe(3);
    } finally { ed.destroy(); }
  });
});

describe('stored lists from before an unset start was null', () => {
  it('read a spelt-out start 1 as unset and keep an explicit 1 stored since', () => {
    const old = { type: 'doc', content: [{ type: 'orderedList', attrs: { start: 1, continueNumbering: false, listStyleName: 'From3' }, content: [] }] };
    expect(readStoredLists(old).content[0].attrs.start).toBeNull();
    const stored = storedListJson({ ...old, content: [{ ...old.content[0], attrs: { start: 1, continueNumbering: false } }] });
    expect(readStoredLists(stored).content[0].attrs).toEqual({ start: 1 });
    expect(readStoredLists([{ header: old }])[0].header.content[0].attrs.start).toBeNull();
  });
});

describe('listStyleOverridden', () => {
  const li = (...c: unknown[]) => ({ type: 'listItem', content: [{ type: 'paragraph' }, ...c] });
  it('a clean subtree is not overridden; `start` is content, not formatting', () => {
    expect(listStyleOverridden({ type: 'orderedList', attrs: { listStyleName: 'Test', start: 4 }, content: [li()] })).toBe(false);
  });
  it('any marker/indent attr anywhere in the subtree overrides', () => {
    expect(listStyleOverridden({ type: 'orderedList', attrs: { listStyleType: 'decimal' }, content: [li()] })).toBe(true);
    expect(listStyleOverridden({
      type: 'orderedList', content: [li({ type: 'bulletList', attrs: { bulletChar: '❖' }, content: [li()] })],
    })).toBe(true);
    expect(listStyleOverridden({ type: 'bulletList', attrs: { indent: 1.5 }, content: [li()] })).toBe(true);
  });
});

describe('the built-ins (the preset gallery)', () => {
  const builtins = builtinListStyles();
  it('ship six presets, ten levels each, none uniform across its levels', () => {
    expect(Object.keys(builtins).sort()).toEqual(
      ['Checklist', 'Diamond Bullets', 'Numbering 1.a.i', 'Numbering with Bullets', 'Outline A.I.1', 'Outline I.A.1']);
    for (const s of Object.values(builtins)) {
      expect(s.levels).toHaveLength(MAX_LIST_LEVELS);
      const markers = new Set(s.levels.map((l) => `${l.kind}:${l.bulletChar ?? l.numType}`));
      expect(markers.size, `${s.name} must differ across levels`).toBeGreaterThan(1);
    }
  });
  it('keep the plain 1.27cm step per level', () => {
    expect(listStyleMarginCm(builtins['Outline I.A.1'], 1)).toBeCloseTo(1.27, 3);
    expect(listStyleMarginCm(builtins['Diamond Bullets'], 3)).toBeCloseTo(3.81, 3);
  });
  it('Outline I.A.1 runs I. A. 1. a) i) with the wide roman labels right-set', () => {
    expect(builtins['Outline I.A.1'].levels.slice(0, 5).map((l) => l.numType)).toEqual(
      ['upper-roman', 'upper-alpha', 'decimal', 'lower-alpha-paren', 'lower-roman-paren']);
    expect(builtins['Outline I.A.1'].levels[0].markerAlign).toBe('right');
  });
  it('Numbering 1.a.i captures the default cycle, so a style switch can lead back', () => {
    expect(builtins['Numbering 1.a.i'].levels.slice(0, 4).map((l) => l.numType)).toEqual(
      ['decimal', 'lower-alpha', 'lower-roman', 'decimal']);
  });
  it('Numbering with Bullets numbers level 1 and dashes the levels below', () => {
    expect(builtins['Numbering with Bullets'].levels[0]).toMatchObject({ kind: 'number', numType: 'decimal' });
    expect(builtins['Numbering with Bullets'].levels[1]).toMatchObject({ kind: 'bullet', bulletChar: '–' });
    expect(builtins['Checklist'].levels[0]).toMatchObject({ kind: 'bullet', bulletChar: '✓' });
  });
});

// Tab into a new level reuses the style a sibling list on that level already carries.
// A named style's level says what a sub-list shows: a button or a marker picked there wins
// over it, on the page and in both files, saved twice, in the text and in a table cell.
describe('a marker picked in the sub-list of a named list style', () => {
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const li = (...content: object[]) => ({ type: 'listItem', content });
  const sheet = builtinStyleSheet();
  const labels = (doc: { descendants: PmNode['descendants'] }) => {
    const out: string[] = [];
    doc.descendants((n) => {
      if (!/^(bullet|ordered)List$/.test(n.type.name)) return true;
      out.push(...plainText(n.type.schema.node('doc', null, [n]).content, sheet).trim().split('\n').map((l) => l.trim().replace('\t', ' ')));
      return false;
    });
    return out.join('|');
  };
  const cell = (list: object) => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [list] }] }] });
  type Act = (ed: Editor) => unknown;
  const bullets: Act = (ed) => ed.commands.toggleBulletList(), numbers: Act = (ed) => ed.commands.toggleOrderedList();
  const char = (c: string): Act => (ed) => ed.commands.setBulletChar(c);
  const top: Act = (ed) => ed.state.doc.descendants((n, pos) => { if (n.text === 'a') ed.commands.setTextSelection(pos + 1); });
  const type = (k: OrderedListType, prefix?: string): Act => (ed) => ed.commands.setOrderedListType(k, prefix);
  const label = (format: string): Act => (ed) => ed.view.dispatch(setNumberFormat(ed.state, format, sheet)!);
  it.each<[string, string, string, Act[], string]>([
    ['bullets over a number', 'Outline I.A.1', 'orderedList', [bullets], 'I. a|◦ b|II. c'],
    ['bullets where the node is one already', 'Outline I.A.1', 'bulletList', [bullets], 'I. a|◦ b|II. c'],
    ['the depth\'s own bullet', 'Outline I.A.1', 'orderedList', [bullets, char('◦')], 'I. a|◦ b|II. c'],
    ['a bullet for a bullet', 'Diamond Bullets', 'bulletList', [char('◦')], '❖ a|◦ b|❖ c'],
    ['numbers over a bullet', 'Diamond Bullets', 'bulletList', [numbers], '❖ a|a. b|❖ c'],
    ['numbers where the node is one already', 'Numbering with Bullets', 'orderedList', [numbers], '1. a|a. b|2. c'],
    ['a number format over a bullet', 'Numbering with Bullets', 'bulletList', [numbers, type('lower-alpha')], '1. a|a. b|2. c'],
    ['bullets and back', 'Outline I.A.1', 'orderedList', [bullets, numbers], 'I. a|A. b|II. c'],
    ['a chain over the whole list', 'Outline I.A.1', 'orderedList', [type('multilevel')], '1. a|1.1. b|2. c'],
    ['another format on top of a chain', 'Outline I.A.1', 'orderedList', [type('multilevel'), top, type('upper-roman')], 'I. a|I.1. b|II. c'],
    ['a letter in brackets on top of a chain', 'Outline I.A.1', 'orderedList', [type('multilevel'), top, type('lower-alpha-paren')], 'a) a|a.1. b|b) c'],
    ['digits on top of a chain again', 'Outline I.A.1', 'orderedList', [type('multilevel'), top, type('upper-roman'), type('decimal')], '1. a|1.1. b|2. c'],
    ['brackets on top of a chain', 'Outline I.A.1', 'orderedList', [type('multilevel'), top, type('lower-alpha-paren', '(')], '(a) a|a.1. b|(b) c'],
    ['one bracket for two on top of a chain', 'Outline I.A.1', 'orderedList', [type('multilevel'), top, type('decimal-paren', '('), type('decimal-paren')], '1) a|1.1. b|2) c'],
    ['a stop for a bracket on top of a chain', 'Outline I.A.1', 'orderedList', [type('multilevel'), top, type('decimal-paren'), type('upper-alpha')], 'A. a|A.1. b|B. c'],
    ['brackets in a sub-list', 'Outline I.A.1', 'orderedList', [type('lower-alpha-paren', '(')], 'I. a|(a) b|II. c'],
    ['one bracket for two', 'Outline I.A.1', 'orderedList', [type('lower-alpha-paren', '('), type('decimal-paren')], 'I. a|1) b|II. c'],
    ['a stop for a bracket of the list\'s own', 'Outline I.A.1', 'orderedList', [type('decimal'), label('(#)'), type('decimal')], 'I. a|1. b|II. c'],
    ['another format within a label text', 'Outline I.A.1', 'orderedList', [type('decimal'), label('§ #:'), type('upper-alpha')], 'I. a|§ A: b|II. c'],
    ['the format a chain\'s top has', 'Outline I.A.1', 'orderedList', [type('multilevel'), top, type('decimal')], '1. a|a. b|2. c'],
  ])('%s', async (_n, name, node, acts, shown) => {
    const list = { type: sheet.list[name].levels[0].kind === 'number' ? 'orderedList' : 'bulletList', attrs: { listStyleName: name },
      content: [li(p('a'), { type: node, content: [li(p('b'))] }), li(p('c'))] };
    for (const content of [list, cell(list)]) {
      const ed = new Editor({ element: document.createElement('div'), extensions: fullExtensions, content: { type: 'doc', content: [content, p('end')] } });
      try {
        ed.state.doc.descendants((n, pos) => { if (n.text === 'b') ed.commands.setTextSelection(pos + 1); });
        for (const act of acts) act(ed);
        expect(labels(ed.state.doc)).toBe(shown);
        for (const [write, read] of [[buildOdt, importOdt], [buildDocx, importDocx]] as const) {
          let json: object = ed.getJSON();
          for (let save = 1; save <= 2; save++) {
            const back = read(await write(json as never, undefined, undefined, undefined, null, undefined, sheet));
            json = back.content;
            expect(labels(ed.schema.nodeFromJSON(json))).toBe(shown);
          }
        }
      } finally { ed.destroy(); }
    }
  });
});

describe('a named list style applied over direct label formatting', () => {
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const li = (...content: object[]) => ({ type: 'listItem', content });
  const sheet = builtinStyleSheet();
  const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const marker = { color: '#ff0000' };
  const bullet = { type: 'bulletList', attrs: { bulletImage: { src, width: 0.3, height: 0.3 }, markerFormat: marker } };
  const chain = { type: 'orderedList', attrs: { listStyleType: 'multilevel', chainTop: 'upper-roman', chainFormat: 'lower-alpha', markerFormat: marker } };
  type Json = { type: string; attrs?: Record<string, unknown>; content?: Json[] };
  const lists = (n: Json): Json[] => [...(/List$/.test(n.type) ? [n] : []), ...(n.content ?? []).flatMap(lists)];
  it.each([
    ['Diamond Bullets', bullet, false], ['Outline I.A.1', bullet, false], ['Outline I.A.1', chain, false],
    ['Diamond Bullets', bullet, true], ['Outline I.A.1', chain, true],
  ] as const)('%s, recording %#', async (name, own, recording) => {
    const styled = { ...own, attrs: { ...own.attrs, listStyleName: name } };
    const ed = new Editor({ element: document.createElement('div'), extensions: fullExtensions, content: { type: 'doc', content: [
      { ...styled, content: [li(p('a'), { ...own, content: [li(p('b'))] })] }, p('end')] } });
    try {
      setRecordChanges(recording);
      const before = ed.getJSON();
      ed.commands.setTextSelection(3);
      ed.commands.setListStyle(name);
      const after = ed.getJSON() as Json;
      expect(lists(after).some(listStyleOverridden)).toBe(false);
      expect(lists(after)).toHaveLength(2);
      if (recording) ed.commands.rejectRevisions(true);
      else {
        for (const [write, read] of [[buildOdt, importOdt], [buildDocx, importDocx]] as const) {
          const back = lists(read(await write(after as never, undefined, undefined, undefined, null, undefined, sheet)).content as Json);
          expect(back[0].attrs?.listStyleName).toBe(name);
          expect(back.some(listStyleOverridden)).toBe(false);
        }
        ed.commands.undo();
      }
      expect(ed.getJSON()).toEqual(before);
    } finally { setRecordChanges(false); ed.destroy(); }
  });
});

describe('list-style memory', () => {
  let editor: Editor;
  afterEach(() => editor?.destroy());
  const li = (...blocks: unknown[]) => ({ type: 'listItem', content: blocks });
  const p = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
  const posOf = (doc: PmNode, text: string) => {
    let pos = 0;
    doc.descendants((node, at) => { if (node.isText && node.text === text) pos = at + 1; });
    return pos;
  };
  // The listStyleType of the nearest ordered-list ancestor of the given text.
  const styleAround = (doc: PmNode, text: string): string | null => {
    const $p = doc.resolve(posOf(doc, text));
    for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === 'orderedList') return ($p.node(d).attrs.listStyleType as string | null) ?? null;
    return null;
  };
  // A 3-item level-1 list whose first item holds a sublist, then 'c' indented a level.
  const indentC = (style: string | null) => {
    const sub = { type: 'orderedList', ...(style ? { attrs: { listStyleType: style } } : {}), content: [li(p('sub'))] };
    editor = new Editor({ extensions: [Document, Paragraph, Text, ListItem, OrderedList, BulletList, Indent],
      content: { type: 'doc', content: [{ type: 'orderedList', content: [li(p('a'), sub), li(p('b')), li(p('c'))] }] } });
    editor.commands.setTextSelection(posOf(editor.state.doc, 'c'));
    editor.commands.indentListForward();
    return editor.state.doc;
  };
  it('stamps a newly nested list with a sibling level-2 explicit style', () => {
    const doc = indentC('lower-alpha-paren');
    expect(styleAround(doc, 'c')).toBe('lower-alpha-paren');
    expect(styleAround(doc, 'sub')).toBe('lower-alpha-paren');
  });
  it('leaves the new list attr-less when no sibling level carries an explicit style', () => {
    expect(styleAround(indentC(null), 'c')).toBeNull();
  });
});

describe('a table inserted in a list', () => {
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const li = (...content: object[]) => ({ type: 'listItem', content });
  const ol = (...items: object[]) => ({ type: 'orderedList', content: items });
  let editor: Editor | null = null;
  afterEach(() => { editor?.destroy(); editor = null; });
  const open = (content: object[]) => {
    editor = new Editor({ element: document.createElement('div'), extensions: fullExtensions, content: { type: 'doc', content } });
    return editor;
  };
  const caretIn = (ed: Editor, text: string) => {
    let at = -1;
    ed.state.doc.descendants((n, pos) => { if (n.isText && n.text === text) at = pos + text.length; });
    ed.commands.setTextSelection(at);
  };
  const numberOf = (ed: Editor, text: string) => {
    let at = -1;
    ed.state.doc.descendants((n, pos) => { if (n.isText && n.text === text) at = pos; });
    return listNumberAt(ed.state.doc, at, builtinStyleSheet())?.parts.join('.');
  };

  it('goes between the list\'s two parts, and the second counts on as the first grows', () => {
    const ed = open([ol(li(p('one')), li(p('two')), li(p('three')))]);
    caretIn(ed, 'two');
    expect(ed.commands.insertTable({ rows: 1, cols: 1, withHeaderRow: false })).toBe(true);
    expect(ed.state.doc.content.content.map((n) => n.type.name).slice(0, 3)).toEqual(['orderedList', 'table', 'orderedList']);
    expect(numberOf(ed, 'three')).toBe('3');
    caretIn(ed, 'one');
    ed.commands.splitListItem('listItem');
    ed.commands.insertContent('one and a half');
    expect(numberOf(ed, 'three')).toBe('4');
    ed.commands.undo();
    expect(numberOf(ed, 'three')).toBe('3');
  });

  // Word's Set Numbering Value: the first item restarts the list, a later one starts a new
  // list there, and the value survives both formats.
  it('sets the numbering value at the caret\'s item', async () => {
    const ed = open([ol(li(p('one')), li(p('two')), li(p('three')))]);
    caretIn(ed, 'one');
    ed.view.dispatch(setNumberingValue(ed.state, 5)!);
    caretIn(ed, 'three');
    ed.view.dispatch(setNumberingValue(ed.state, 20)!);
    expect(['one', 'two', 'three'].map((t) => numberOf(ed, t))).toEqual(['5', '6', '20']);
    const starts = (doc: { content?: { type: string; attrs?: { start?: number } }[] }) =>
      (doc.content ?? []).filter((n) => n.type === 'orderedList').map((n) => n.attrs?.start);
    const json = ed.getJSON() as never;
    expect(starts(importDocx(await buildDocx(json)).content as never)).toEqual([5, 20]);
    expect(starts(importOdt(await buildOdt(json)).content as never)).toEqual([5, 20]);
  });

  it('cut below the first level, counts both levels on through an item without a label', () => {
    const ed = open([ol(li(p('A'), ol(li(p('a1')), li(p('a2')))), li(p('B')))]);
    caretIn(ed, 'a1');
    expect(ed.commands.insertTable({ rows: 1, cols: 1, withHeaderRow: false })).toBe(true);
    expect(ed.state.doc.child(1).type.name).toBe('table');
    expect(numberOf(ed, 'a2')).toBe('1.b');
    expect(numberOf(ed, 'B')).toBe('2');
    expect(() => ed.state.doc.check()).not.toThrow();
  });

  // The empty item goes on below the table, its number and those after it unchanged.
  const empty = { type: 'listItem', content: [{ type: 'paragraph' }] };
  const ul = (...items: object[]) => ({ type: 'bulletList', content: items });
  const cell = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('cell')] }] }] };
  const posOfEmpty = (ed: Editor) => {
    let at = -1;
    ed.state.doc.descendants((n, pos) => { if (n.type.name === 'paragraph' && !n.content.size && at < 0) at = pos + 1; });
    return at;
  };
  it.each<[string, object[], string, Record<string, string>]>([
    ['the last item', [ol(li(p('one')), empty)], 'ol[one] table ol[·]', { '·': '2' }],
    ['an item between two', [ol(li(p('one')), empty, li(p('three')))], 'ol[one] table ol[·,three]', { '·': '2', three: '3' }],
    ['the first item', [ol(empty, li(p('two')))], 'table ol[·,two]', { '·': '1', two: '2' }],
    ['a bullet', [ul(li(p('one')), empty, li(p('three')))], 'ul[one] table ul[·,three]', {}],
    ['a later sub-item', [ol(li(p('A'), ol(li(p('a1')), empty, li(p('a3')))), li(p('B')))], 'ol[A,a1] table ol[·,a3,B]', { '·': '1.b', a3: '1.c', B: '2' }],
    ['the first sub-item', [ol(li(p('A'), ol(empty, li(p('a2')))), li(p('B')))], 'ol[A] table ol[·,a2,B]', { '·': '1.a', a2: '1.b', B: '2' }],
    ['a sub-bullet', [ol(li(p('A'), ul(empty)), li(p('B')))], 'ol[A] table ol[·,B]', { B: '2' }],
    ['the first item below a table', [cell, ol(empty, li(p('two')))], 'table ol[·] table ol[two]', { two: '2' }],
  ])('%s, being empty, goes on below it', async (_what, content, want, numbers) => {
    for (const recording of [false, true]) {
      const ed = open(content);
      const before = ed.getJSON();
      setRecordChanges(recording);
      ed.commands.setTextSelection(posOfEmpty(ed));
      expect(ed.commands.insertTable({ rows: 1, cols: 1, withHeaderRow: false })).toBe(true);
      expect(ed.isActive('table')).toBe(true);
      const shape = (doc: PmNode) => doc.content.content.filter((n) => n.type.name !== 'paragraph').map((n) => {
        const texts: string[] = [];
        n.descendants((b) => { if (b.isTextblock) texts.push(b.textContent || '·'); });
        return n.type.name === 'table' ? 'table' : `${n.type.name === 'orderedList' ? 'ol' : 'ul'}[${texts}]`;
      }).join(' ');
      expect(shape(ed.state.doc)).toBe(want);
      const check = (doc: PmNode) => doc.descendants((n, pos) => {
        const text = n.isTextblock ? n.textContent || '·' : '';
        if (numbers[text] && doc.resolve(pos).parent.type.name === 'listItem') expect(listNumberAt(doc, pos + 1, builtinStyleSheet())?.parts.join('.'), text).toBe(numbers[text]);
      });
      check(ed.state.doc);
      if (!recording) for (const back of [importDocx(await buildDocx(ed.getJSON() as never)), importOdt(await buildOdt(ed.getJSON() as never))]) {
        const doc = ed.schema.nodeFromJSON(back.content);
        expect(shape(doc)).toBe(want);
        check(doc);
      }
      ed.commands.undo();
      expect(ed.getJSON()).toEqual(before);
      setRecordChanges(false);
      ed.destroy();
    }
  });

  it('an index in an empty item leaves it below too', () => {
    const ed = open([ol(li(p('one')), empty, li(p('three')))]);
    ed.commands.setTextSelection(posOfEmpty(ed));
    expect(ed.commands.setTableOfContents('toc')).toBe(true);
    expect(ed.state.doc.content.content.slice(0, 3).map((n) => `${n.type.name} ${n.childCount}`)).toEqual(['orderedList 1', 'tableOfContents 0', 'orderedList 2']);
  });

  // An index is block-only content too: it cuts a list as a table does, and goes after the
  // outermost table or text box's paragraph it was asked for in, leaving each whole.
  it.each([
    ['a list', [ol(li(p('one')), li(p('two')))], 'one', 'orderedList tableOfContents orderedList'],
    ['a cell', [p('A'), { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('cell')] }] }] }], 'cell', 'paragraph table tableOfContents'],
    ['a nested cell', [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('outer'),
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('inner')] }] }] }] }] }] }], 'inner', 'table tableOfContents'],
    ['a text box', [{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 160, height: 60 }, content: [p('boxed')] }] }], 'boxed', 'paragraph tableOfContents'],
  ])('goes beside %s, not into it', (_where, content, at, want) => {
    // jsdom has none, and a text box's node view fits itself through one.
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
    const ed = open(content);
    const before = ed.state.doc.textContent;
    caretIn(ed, at);
    expect(ed.commands.setTableOfContents('toc')).toBe(true);
    expect(ed.state.doc.content.content.map((n) => n.type.name).join(' ').replace(/ paragraph$/, '')).toBe(want);
    expect(ed.state.doc.textContent).toBe(before);
  });
});

// Nine levels, the deepest a .docx numbers: indenting further does nothing, as at any limit.
describe('indenting a list item', () => {
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  // `n` levels down to `last`, with `extra` items of their own below it.
  const chain = (n: number, extra = 0): object => ({ type: 'bulletList', content: n > 1
    ? [{ type: 'listItem', content: [p(`L${n}`), chain(n - 1, extra)] }]
    : [{ type: 'listItem', content: [p('first')] }, { type: 'listItem', content: [p('last'), ...(extra ? [chain(extra)] : [])] }] });
  const sinks = (n: number, extra = 0) => {
    const editor = new Editor({ element: document.createElement('div'), extensions: fullExtensions, content: { type: 'doc', content: [chain(n, extra)] } });
    let at = -1;
    editor.state.doc.descendants((node, pos) => { if (node.isText && node.text === 'last') at = pos + 1; });
    editor.commands.setTextSelection(at);
    const can = editor.can().sinkListItem('listItem');
    const did = editor.commands.indentListForward();
    editor.destroy();
    expect(did).toBe(can);
    return did;
  };
  it('gives a new sub-list the text of its multilevel chain, a plain one none', () => {
    const ol = (attrs: object | null, ...content: object[]) => ({ type: 'orderedList', ...(attrs ? { attrs } : {}), content });
    const li = (...content: object[]) => ({ type: 'listItem', content });
    const sunk = (doc: object) => {
      const editor = new Editor({ element: document.createElement('div'), extensions: fullExtensions, content: { type: 'doc', content: [doc] } });
      editor.commands.setTextSelection(editor.state.doc.content.size - 4);
      editor.commands.indentListForward();
      const out: unknown[] = [];
      editor.state.doc.descendants((n) => { if (n.type.name === 'orderedList') out.push(n.attrs.numSuffix); });
      editor.destroy();
      return out;
    };
    const top = { listStyleType: 'multilevel' };
    expect(sunk(ol(top, li(p('a'), ol({ numSuffix: '' }, li(p('b')))), li(p('c')), li(p('last'))))).toEqual([null, '', '']);
    expect(sunk(ol({ ...top, numSuffix: '' }, li(p('a')), li(p('last'))))).toEqual(['', '']);
    expect(sunk(ol(top, li(p('a')), li(p('last'))))).toEqual([null, null]);
    expect(sunk(ol({ numSuffix: '' }, li(p('a')), li(p('last'))))).toEqual(['', null]);
  });
  it.each([[8, 0, true], [9, 0, false], [7, 1, true], [8, 1, false]])('%i levels, %i below the item: %s', (n, extra, ok) => {
    expect(sinks(n, extra)).toBe(ok);
  });
  // Nesting indents a list, so an item's paragraph loses a left indent; its right indent
  // is its own, in both formats.
  it('keeps an item paragraph its right indent, not its left one', () => {
    const editor = new Editor({ element: document.createElement('div'), extensions: fullExtensions, content: { type: 'doc', content: [chain(1)] } });
    editor.commands.command(({ tr }) => {
      editor.state.doc.descendants((node, pos) => { if (node.type.name === 'paragraph') tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: 1, indentRight: -0.33 }); });
      return true;
    });
    const attrs: Record<string, unknown>[] = [];
    editor.state.doc.descendants((node) => { if (node.type.name === 'paragraph') attrs.push(node.attrs); });
    editor.destroy();
    expect(attrs.map((a) => [a.indent, a.indentRight])).toEqual([[null, -0.33], [null, -0.33]]);
  });
});

describe('keys at a list item\'s edges', () => {
  const p = (text: string, attrs?: object) => ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content: text ? [{ type: 'text', text }] : [] });
  const li = (...content: object[]) => ({ type: 'listItem', content });
  const ol = (...content: object[]) => ({ type: 'orderedList', content });
  const show = (n: PmNode): string => n.isTextblock ? n.textContent || '_'
    : `${n.type.name === 'listItem' ? '' : n.type.name === 'doc' ? '' : 'L'}(${n.content.content.map(show).join(' ')})`;
  // The document after `key` at the end of the text `at` (or `off` into it), taken back by one
  // undo in either history.
  const stages: string[] = [];
  const press = (key: string, at: string, content: object[], yjs: boolean, off?: number) => {
    const editor = new Editor({ element: document.createElement('div'), extensions: fullExtensions, content: { type: 'doc', content } });
    const undo = yjs ? attachYjsUndo(editor, new Y.Doc()) : null;
    const before = editor.state.doc;
    let pos = -1;
    before.descendants((n, start) => { if (n.isTextblock && n.textContent === at) pos = start + 1 + (off ?? n.content.size); });
    editor.commands.setTextSelection(pos);
    undo?.undoManager.stopCapturing();
    for (const k of key.split(' ')) {
      const event = new KeyboardEvent('keydown', { key: k.replace('Shift+', ''), shiftKey: k.startsWith('Shift+') });
      editor.view.someProp('handleKeyDown', (f) => f(editor.view, event));
      if (k === 'Tab') stages.push(show(editor.state.doc));
    }
    const out = show(editor.state.doc);
    editor.commands.undo();
    expect(show(editor.state.doc)).toBe(show(before));
    undo?.detach();
    editor.destroy();
    return out;
  };
  it.each([
    ['the next item', 'a', [ol(li(p('a')), li(p('b'), ol(li(p('c')))))], '(L((ab L((c)))))'],
    ['its own sub-list', 'a', [ol(li(p('a'), ol(li(p('b')), li(p('c')))))], '(L((ab L((c)))))'],
    ['a sub-list with one of its own', 'a', [ol(li(p('a'), ol(li(p('b'), ol(li(p('c')))), li(p('d')))))], '(L((ab L((L((c))) (d)))))'],
    ['an item a level up', 'b', [ol(li(p('a'), ol(li(p('b')))), li(p('c'), ol(li(p('d')))))], '(L((a L((bc) (d)))))'],
    ['the paragraph after the list', 'a', [ol(li(p('a'))), p('b')], '(L((ab)))'],
    ['an empty item: it goes', '', [ol(li(p('')), li(p('b')))], '(L((b)))'],
    ['an empty paragraph before the list: it goes', '', [p(''), ol(li(p('b')))], '(L((b)))'],
    ['a page break: it goes first', 'a', [ol(li(p('a')), li(p('b', { breakBefore: 'page' })))], '(L((a) (b)))'],
  ])('Delete before %s', (_name, at, content, out) => {
    for (const yjs of [false, true]) expect(press('Delete', at, content, yjs)).toBe(out);
  });
  it('Shift+Tab lifts the first item of an indented sub-list', () => {
    const doc = [ol(li(p('a'), { ...ol(li(p('b')), li(p('c'))), attrs: { indent: 1.25 } }))];
    for (const yjs of [false, true]) expect(press('Shift+Tab', 'b', doc, yjs)).toBe('(L((a) (b L((c)))))');
  });
  // Measured in LibreOffice: Tab moves this one item a level down, Shift+Tab takes that back.
  it.each([
    ['a sub-list', 'b', [ol(li(p('a'), ol(li(p('b')), li(p('c')))))], '(L((a L((L((b))) (c)))))'],
    ['an indented sub-list', 'b', [ol(li(p('a'), { ...ol(li(p('b')), li(p('c'))), attrs: { indent: 1.25 } }))], '(L((a L((L((b))) (c)))))'],
    ['a sub-list with one below', 'b', [ol(li(p('a'), ol(li(p('b'), ol(li(p('c')))), li(p('d')))))], '(L((a L((L((b L((c))))) (d)))))'],
    ['the only item', 'b', [ol(li(p('a'), ol(li(p('b')))))], '(L((a L((L((b)))))))'],
  ])('Tab on the first item of %s, then Shift+Tab', (_name, at, content, deeper) => {
    stages.length = 0;
    const before = press('', at, content, false);
    expect(press('Tab Shift+Tab', at, content, false, 0)).toBe(before);
    expect(stages).toEqual([deeper]);
  });

  // The level at the text's start, in an empty item and over several paragraphs; else a tab.
  const text = (t: string) => ({ type: 'text', text: t });
  const box = { type: 'contentControl', attrs: { kind: 'checkbox' } };
  const par = (...content: object[]) => ({ type: 'paragraph', content });
  const frame = (wrap: string) => ({ type: 'image', attrs: { src: 'data:,', wrap } });
  const heading = { type: 'heading', attrs: { level: 1 }, content: [text('bcd')] };
  // `from` and `to` count into the second item; `out` is its text with the tab, or null for the level.
  it.each<[string, object[], number, number, string | null]>([
    ['at the start', [p('bcd')], 2, 2, null],
    ['inside the text', [p('bcd')], 3, 3, 'b\tcd'],
    ['at the end', [p('bcd')], 5, 5, 'bcd\t'],
    ['in an empty item', [p('')], 2, 2, null],
    ['over part of the text', [p('bcd')], 3, 4, 'b\td'],
    ['over all of one paragraph', [p('bcd')], 2, 5, '\t'],
    ['over two paragraphs', [p('bcd'), p('efg')], 3, 9, null],
    ['at the start of a further paragraph', [p('bcd'), p('efg')], 7, 7, null],
    ['inside a further paragraph', [p('bcd'), p('efg')], 8, 8, 'bcde\tfg'],
    ['inside a heading', [heading], 3, 3, 'b\tcd'],
    ['at the start of a heading', [heading], 2, 2, null],
    ['behind a check box', [par(box, text(' bcd'))], 4, 4, null],
    ['inside a check list\'s text', [par(box, text(' bcd'))], 5, 5, ' b\tcd'],
    ['behind a floating picture at the start', [par(frame('left'), text('bcd'))], 3, 3, null],
    ['behind a picture in the line', [par(frame('inline'), text('bcd'))], 3, 3, '\tbcd'],
  ])('Tab %s', (_name, item, from, to, out) => {
    for (const recording of [false, true]) {
      const editor = new Editor({ element: document.createElement('div'), extensions: fullExtensions, content: { type: 'doc', content: [ol(li(p('a')), li(...item)), p('z')] } });
      const second = 1 + editor.state.doc.child(0).child(0).nodeSize;
      editor.commands.setTextSelection({ from: second + from, to: second + to });
      setRecordChanges(recording);
      editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: 'Tab' })));
      setRecordChanges(false);
      const list = editor.state.doc.child(0);
      expect(list.childCount).toBe(out === null ? 1 : 2);
      if (out !== null && (!recording || from === to)) expect(list.child(1).textContent).toBe(out);
      editor.destroy();
    }
  });
  it('a command still changes the level wherever the caret is', () => {
    const editor = new Editor({ element: document.createElement('div'), extensions: fullExtensions, content: { type: 'doc', content: [ol(li(p('a')), li(p('bcd')))] } });
    editor.commands.setTextSelection(9);
    editor.commands.indentListForward();
    expect(show(editor.state.doc.child(0))).toBe('L((a L((bcd))))');
    editor.destroy();
  });
});

it('Enter over text from one item into another opens a new item', () => {
  const editor = new Editor({ extensions: fullExtensions, content: '<ul><li><p>abcd</p></li><li><p>efgh</p></li><li><p>ijkl</p></li></ul>' });
  editor.commands.setTextSelection({ from: 5, to: 21 });
  editor.commands.keyboardShortcut('Enter');
  expect(editor.state.doc.toString()).toBe('doc(bulletList(listItem(paragraph("ab")), listItem(paragraph("kl"))))');
  editor.destroy();
});
