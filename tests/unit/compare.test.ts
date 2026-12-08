// What comparing promises: however two documents differ, the recorded changes lead from one
// to the other, and from the other back, with what is the same left untouched.
import { describe, it, expect } from 'vitest';
import { open } from '../trackChangesCases';
import { recordDifferences, recordZoneDifferences } from '../../src/lib/editor/compare';
import { connectZones, zoneNodeOf } from '../../src/lib/editor/zoneReview';
import { StateStep } from '../../src/lib/editor/extensions/stateHistory';
import { settledDoc } from '../../src/lib/editor/extensions/trackChanges';
import type { HfDoc } from '../../src/lib/storage/headerFooter';
import { revisions } from '../../src/lib/editor/extensions/trackChanges';

const LIST = '<ul><li><p>one</p></li><li><p>two</p></li></ul><p>tail</p>';
const TABLE = (a: string) => `<table><tbody><tr><td><p>${a}</p></td><td><p>b</p></td></tr></tbody></table><p>x</p>`;

const CASES: [string, string, string, number][] = [
  ['a word changed', '<p>the quick fox</p>', '<p>the slow fox</p>', 1],
  ['a word added', '<p>the fox</p>', '<p>the quick fox</p>', 1],
  ['a word removed', '<p>the quick fox</p>', '<p>the fox</p>', 1],
  ['the same', '<p>same</p><p>text</p>', '<p>same</p><p>text</p>', 0],
  ['a block added', '<p>aa</p><p>cc</p>', '<p>aa</p><p>bb</p><p>cc</p>', 1],
  ['a block removed', '<p>aa</p><p>bb</p><p>cc</p>', '<p>aa</p><p>cc</p>', 1],
  ['the last block removed', '<p>aa</p><p>bb</p>', '<p>aa</p>', 1],
  ['a block added at the end', '<p>aa</p>', '<p>aa</p><p>bb</p>', 1],
  ['a block added at the start', '<p>bb</p>', '<p>aa</p><p>bb</p>', 1],
  ['a block turned heading', '<p>aa</p><p>tail</p>', '<h1>aa</h1><p>tail</p>', 2],
  ['a list item changed', LIST, LIST.replace('two', 'three'), 1],
  ['a list item added', LIST, LIST.replace('<li><p>two', '<li><p>new</p></li><li><p>two'), 1],
  ['a list item removed', LIST, LIST.replace('<li><p>two</p></li>', ''), 1],
  ['a cell changed', TABLE('aa'), TABLE('zz'), 1],
  ['a table added', '<p>aa</p><p>bb</p>', `<p>aa</p>${TABLE('t')}<p>bb</p>`, 1],
  ['two places', '<p>one two three</p><p>keep</p><p>four five</p>', '<p>one 2 three</p><p>keep</p><p>four 5</p>', 2],
];

const paragraphs = (e: ReturnType<typeof open>) => {
  const out: string[] = [];
  e.state.doc.descendants((n) => { if (n.isTextblock) out.push(`${n.type.name}:${n.textContent}`); return !n.isTextblock; });
  return out;
};

describe('comparing two documents', () => {
  it.each(CASES)('%s', (_name, before, after, changes) => {
    const [from, to] = [open(before), open(after)];
    const run = (theirs: boolean) => {
      const e = open(before), { tr } = e.state;
      expect(recordDifferences(tr, e.schema.nodeFromJSON(to.getJSON()), 'Ann', theirs)).toBe(changes > 0);
      e.view.dispatch(tr);
      const seen = revisions(e.state.doc);
      expect(seen.every((r) => r.author === 'Ann')).toBe(true);
      return e;
    };

    // This document the older: accepting gives the other, rejecting this one.
    const merged = run(true);
    expect(revisions(merged.state.doc).length > 0).toBe(changes > 0);
    const merge = merged.getJSON();
    merged.commands.acceptRevisions(true);
    expect(paragraphs(merged)).toEqual(paragraphs(to));
    const back = open(merge);
    back.commands.rejectRevisions(true);
    expect(back.getJSON()).toEqual(from.getJSON());

    // This document the newer: the other way round, and its own text still reads as it did.
    const compared = run(false);
    const both = compared.getJSON();
    compared.commands.rejectRevisions(true);
    expect(paragraphs(compared)).toEqual(paragraphs(to));
    const kept = open(both);
    kept.commands.acceptRevisions(true);
    expect(kept.getJSON()).toEqual(from.getJSON());
  });

  it('leaves text already struck, and records a difference in format alone as a format change', () => {
    const mine = '<p><strong>keep</strong> this</p><p>and <span data-deletion="d" data-rev-author="B" data-rev-date="2020-01-01T00:00:00Z">gone </span>that</p><h2>title</h2><p>end</p>';
    const file = '<p>keep this</p><p>and those</p><h2 style="text-align: center">title</h2><p>end</p>';
    const run = (theirs: boolean) => {
      const e = open(mine), { tr } = e.state;
      expect(recordDifferences(tr, e.schema.nodeFromJSON(open(file).getJSON()), 'Ann', theirs)).toBe(true);
      e.view.dispatch(tr);
      return e;
    };
    const bold = (e: ReturnType<typeof open>) => e.state.doc.child(0).firstChild!.marks.some((m) => m.type.name === 'bold');
    const centred = (e: ReturnType<typeof open>) => e.state.doc.child(2).attrs.textAlign === 'center';
    // Merge takes the file's format, recorded: accepting keeps it, rejecting gives this one's.
    const merged = run(true);
    expect(revisions(merged.state.doc).map((r) => [r.kind, r.author, r.text]).slice(0, 4)).toEqual([
      ['formatChange', 'Ann', 'keep'], ['deletion', 'B', 'gone '], ['deletion', 'Ann', 'that'], ['insertion', 'Ann', 'those'],
    ]);
    expect(merged.state.doc.child(2).attrs.revFormat).toMatchObject({ author: 'Ann' });
    expect([bold(merged), centred(merged)]).toEqual([false, true]);
    merged.commands.rejectRevisions(true);
    expect([bold(merged), centred(merged)]).toEqual([true, false]);
    // Compare keeps this one's format over the file's: rejecting gives the file's.
    const compared = run(false);
    expect([bold(compared), centred(compared)]).toEqual([true, false]);
    compared.commands.rejectRevisions(true);
    expect([bold(compared), centred(compared)]).toEqual([false, true]);
  });

  it('compares the notes\' text, paired in order, whatever the files number them', () => {
    const doc = (a: string, id: string) => ({ type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'body' }, { type: 'noteRef', attrs: { id, kind: 'footnote' } }] },
      { type: 'noteSection', content: [{ type: 'note', attrs: { id, kind: 'footnote' }, content: [{ type: 'text', text: a }] }] },
    ] });
    const e = open(doc('old note', 'n1')), { tr } = e.state;
    expect(recordDifferences(tr, e.schema.nodeFromJSON(doc('new note', 'n7')), 'Ann', true)).toBe(true);
    e.view.dispatch(tr);
    expect(revisions(e.state.doc).map((r) => [r.kind, r.text])).toEqual([['deletion', 'old'], ['insertion', 'new']]);
    e.commands.acceptRevisions(true);
    expect(e.state.doc.lastChild!.textContent).toBe('new note');
  });

  it('compares the headers and footers, each against the file\'s zone of its id', () => {
    const zone = (text: string): HfDoc => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
    const mine: Record<string, HfDoc> = { 'hf:0:header': zone('Draft one'), 'hf:0:footer': zone('same'), 'hf:1:header': null };
    const file: Record<string, HfDoc> = { 'hf:0:header': zone('Final one'), 'hf:0:footer': zone('same'), 'hf:1:header': zone('added') };
    const disconnect = connectZones({ body: () => null, list: () => Object.entries(mine).map(([id, doc]) => ({ id, doc })), open: () => {}, live: () => null });
    try {
      for (const theirs of [true, false]) {
        const { tr } = open('<p>body</p>').state;
        expect(recordZoneDifferences(tr, (id) => file[id] ?? null, 'Ann', theirs)).toBe(true);
        const steps = tr.steps.filter((s): s is StateStep => s instanceof StateStep);
        expect(steps.map((s) => s.id)).toEqual(['hf:0:header', 'hf:1:header']);
        for (const step of steps) {
          const recorded = zoneNodeOf(step.to as HfDoc)!;
          expect(revisions(recorded).every((r) => r.author === 'Ann')).toBe(true);
          // Merge: accepting gives the file's zone. Compare: rejecting does.
          expect(settledDoc(recorded, theirs).textContent).toBe(zoneNodeOf(file[step.id])!.textContent);
          expect(settledDoc(recorded, !theirs).textContent).toBe(zoneNodeOf(mine[step.id])!.textContent);
        }
      }
      const { tr } = open('<p>body</p>').state;
      expect(recordZoneDifferences(tr, (id) => mine[id], 'Ann', true)).toBe(false);
    } finally { disconnect(); }
  });
});
