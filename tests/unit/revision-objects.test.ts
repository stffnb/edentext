// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A recorded change without text says what object it holds, for the card to name.
import { describe, it, expect, afterEach } from 'vitest';
import { getSchema, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';
import { revisions } from '../../src/lib/editor/extensions/trackChanges';
import { recordDifferences } from '../../src/lib/editor/compare';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { closeEditors } from '../openEditors';
import { open, select } from '../trackChangesCases';

type N = any;
const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const para = (...content: N[]): N => ({ type: 'paragraph', content });
const image = (attrs = {}): N => ({ type: 'image', attrs: { src: PIC, width: 40, height: 20, ...attrs } });
const box = (attrs = {}): N => ({ type: 'textBox', attrs: { width: 100, height: 40, ...attrs }, content: [para({ type: 'text', text: 'inside' })] });
const note = (kind: string): N => ({ type: 'noteRef', attrs: { id: 'n1', kind, text: '1' } });

const OBJECTS: [string, N][] = [
  ['picture', image()],
  ['chart', image({ chart: { type: 'column', title: '', categories: ['a'], series: [{ name: 's', values: [1] }] } })],
  ['textBox', box()],
  ['shape', box({ shapeKind: 'ellipse' })],
  ['group', { type: 'frameGroup', attrs: { width: 100, height: 40 }, content: [image(), image()] }],
  ['equation', { type: 'formula', attrs: { latex: '' } }],
  ['footnote', note('footnote')],
  ['endnote', note('endnote')],
  ['lineBreak', { type: 'hardBreak' }],
  ['pageNumber', { type: 'pageNumber' }],
  ['pageCount', { type: 'pageCount' }],
  ['indexEntry', { type: 'indexEntry', attrs: { term: 'word' } }],
  ['citation', { type: 'bibliographyEntry' }],
  ['crossRef', { type: 'crossRef' }],
  ['field', { type: 'docInfoField' }],
];
const marked = (node: N, kind: string, more = {}): N => ({ ...node, marks: [{ type: kind, attrs: { id: 'r1', author: 'Ada', date: '2026-08-14T10:00:00.000Z', ...more } }] });
const text = (t: string): N => ({ type: 'text', text: t });
const inCell = (p: N): N => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p] }] }] });
const read = (...content: N[]): PMNode => getSchema(extensions).nodeFromJSON({ type: 'doc', content });
const seen = (doc: PMNode) => revisions(doc).map((r) => [r.kind, r.text.replace(/\n/g, ''), r.object]);

afterEach(() => { setRecordChanges(false); return closeEditors(); });

describe('a recorded change without text', () => {
  it.each(OBJECTS)('names its %s, inserted or deleted, in the body and in a cell', (name, node) => {
    for (const kind of ['insertion', 'deletion']) for (const around of [(p: N) => p, inCell]) {
      expect(seen(read(around(para(text('a '), marked(node, kind), text(' b'))), para(text('last'))))).toEqual([[kind, '', name]]);
    }
  });

  it('names it on both halves of a move, and the first of several', () => {
    const move = { moveId: 'm1' };
    const doc = read(
      para(text('a '), marked(image(), 'deletion', move)), para(text('b '), { ...marked(image(), 'insertion', { ...move, id: 'r2' }) }),
      para(text('c '), marked(box(), 'insertion', { id: 'r3', date: 'x' }), marked(image(), 'insertion', { id: 'r3', date: 'x' })),
    );
    expect(revisions(doc).map((r) => [r.kind, !!r.moved, r.object])).toEqual([['deletion', true, 'picture'], ['insertion', true, 'picture'], ['insertion', false, 'textBox']]);
  });

  it('quotes the text beside an object, without a note\'s number, and a ruby\'s base', () => {
    const doc = read(para(marked(text('word'), 'insertion'), marked(note('footnote'), 'insertion')),
      para(text('x '), marked({ type: 'ruby', attrs: { base: '漢字', text: 'かんじ' } }, 'insertion', { id: 'r2', date: 'x' })));
    expect(revisions(doc).map((r) => r.text)).toEqual(['word', '漢字']);
  });

  it.each<[string, string | undefined, (e: Editor) => unknown]>([
    ['a page break', 'pageBreak', (e) => e.commands.insertPageBreak()],
    ['a column break', 'columnBreak', (e) => e.commands.insertColumnBreak()],
    ['a line', 'horizontalLine', (e) => e.commands.insertHorizontalLine()],
    ['Enter', undefined, (e) => e.commands.splitBlock()],
  ])('knows %s from an empty paragraph', (_name, object, act) => {
    const e = open('<p>first</p><p>second</p>');
    setRecordChanges(true);
    select(e, 6);
    act(e);
    expect(seen(e.state.doc)).toEqual([['insertion', '', object]]);
  });

  it('leaves an empty paragraph struck before a page break an empty paragraph', () => {
    const rev = { deletion: { id: 'r1', author: 'Ada', date: 'x' } };
    const docOf = (...first: N[]) => read(para(text('a')), { ...para(...first), attrs: { revMark: rev } }, { ...para(text('b')), attrs: { breakBefore: 'page' } });
    expect(seen(docOf())).toEqual([['deletion', '', undefined]]);
    expect(seen(docOf(text('t')))).toEqual([['deletion', '', 'pageBreak']]);
  });

  it('names what a comparison adds and takes', () => {
    const e = open({ type: 'doc', content: [para(text('a '), image()), para(text('last'))] });
    const other = e.schema.nodeFromJSON({ type: 'doc', content: [para(text('a '), box()), para(text('last'))] });
    const { tr } = e.state;
    expect(recordDifferences(tr, other, 'Ada', true)).toBe(true);
    expect(revisions(tr.doc).map((r) => `${r.kind} ${r.object}`).sort()).toEqual(['deletion picture', 'insertion textBox']);
  });
});
