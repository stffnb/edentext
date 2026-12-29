// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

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
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { genDoc, int, mulberry32, pick, type Rng } from '../fuzzDoc';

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

  it('finds no change in the file a document was just saved to: headings from the gallery, dates', async () => {
    const date = (fixed: boolean, format = 'mdy_long') => ({ type: 'dateTimeField', attrs: { kind: 'date', format, fixed, value: '2026-12-29T21:17:10' } });
    const text = (t: string, ...marks: string[]) => ({ type: 'text', text: t, marks: marks.map((type) => ({ type })) });
    const doc = { type: 'doc', content: [
      { type: 'heading', attrs: { level: 1, styleName: 'Heading 1' }, content: [text('Minutes')] },
      { type: 'paragraph', content: [text('Date: '), date(true), text(' in '), text('room 4', 'bold')] },
      { type: 'paragraph', content: [text('Printed '), date(false)] },
    ] };
    for (const file of [importDocx(await buildDocx(doc as never)), importOdt(await buildOdt(doc as never))]) {
      const e = open('<p></p>');
      e.commands.setContent(doc);
      const { tr } = e.state, other = settledDoc(e.schema.nodeFromJSON(file.content), true);
      expect(recordDifferences(tr, other, 'Ann', false), JSON.stringify(tr.doc.toJSON())).toBe(false);
      // An edit behind the date is that edit alone.
      e.commands.insertContentAt(e.state.doc.child(0).nodeSize + e.state.doc.child(1).nodeSize - 1, ' or 5');
      const { tr: edited } = e.state;
      recordDifferences(edited, other, 'Ann', false);
      e.view.dispatch(edited);
      expect(revisions(e.state.doc).map((r) => `${r.kind}:${r.text}`)).toEqual(['insertion: or 5']);
    }
  });

  it('quotes a field that is all a change holds', () => {
    const e = open('<p>Date</p>');
    const { tr } = e.state, other = open('<p>Date</p>');
    other.commands.insertContentAt(5, { type: 'dateTimeField', attrs: { kind: 'date', format: 'mdy_long', fixed: true, value: '2026-12-29T21:17:10' } });
    recordDifferences(tr, e.schema.nodeFromJSON(other.getJSON()), 'Ann', true);
    e.view.dispatch(tr);
    expect(revisions(e.state.doc).map((r) => r.text)).toEqual(['December 29, 2026']);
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

  it('records a caption added ahead as that caption alone, not the renumbered ones after it', () => {
    const cap = (t: string) => `<p>${t} <span data-seq data-seq-category="figure"></span></p>`;
    const [e, file] = [open(`${cap('one')}<p>x</p>`), open(`${cap('zero')}${cap('one')}<p>x</p>`)];
    for (const x of [e, file]) x.emit('create', { editor: x });
    const { tr } = e.state;
    expect(recordDifferences(tr, e.schema.nodeFromJSON(file.getJSON()), 'Ann', true)).toBe(true);
    e.view.dispatch(tr);
    expect(revisions(e.state.doc).map((r) => r.kind)).toEqual(['insertion']);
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

// A document and the same with a few edits: words, a block in or out, a run made bold or not.
// Tables, rows and cells: what a change can record, with the empty cell and the header one.
const looks = (doc: any) => {
  const out: any[] = [];
  doc.descendants((n: any) => { if (n.type.spec.tableRole) out.push([n.type.name, Object.fromEntries(Object.entries(n.attrs).filter(([k, v]) => v != null && v !== false && k !== 'revFormat'))]); });
  return out;
};
describe('comparing the format of tables', () => {
  const cell = (text: string, attrs: any = {}, type = 'tableCell') => ({ type, attrs, content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] });
  const table = (attrs: any, ...rows: any[]) => ({ type: 'doc', content: [{ type: 'table', attrs, content: rows.map(([a, ...cells]) => ({ type: 'tableRow', attrs: a, content: cells })) }, { type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] });
  const plain = table({}, [{}, cell('a'), cell('')], [{}, cell('b'), cell('c')]);
  const PAIRS: [string, any, any, boolean][] = [
    ['a table', plain, table({ align: 'center', cellPadding: [0.1, 0.2, 0.1, 0.2] }, [{}, cell('a'), cell('')], [{}, cell('b'), cell('c')]), true],
    ['a row', plain, table({}, [{ rowHeight: 2 }, cell('a'), cell('')], [{}, cell('b'), cell('c')]), true],
    ['cells, one empty, one of changed text', plain, table({}, [{}, cell('a'), cell('', { backgroundColor: '#FF0000' })], [{}, cell('b'), cell('new', { verticalAlign: 'middle' })]), true],
    ['a header row', plain, table({}, [{}, cell('a', {}, 'tableHeader'), cell('', {}, 'tableHeader')], [{}, cell('b'), cell('c')]), true],
    ['column widths alone, which are no format', plain, table({}, [{}, cell('a', { colwidth: [90] }), cell('', { colwidth: [50] })], [{}, cell('b', { colwidth: [90] }), cell('c', { colwidth: [50] })]), false],
  ];
  it.each(PAIRS.flatMap(([n, a, b, k]) => [[n, a, b, k], [`${n}, back`, b, a, k]] as [string, any, any, boolean][]))('%s', (_n, a, b, changes) => {
    for (const theirs of [true, false]) {
      const run = (accept: boolean) => {
        const e = open(a), before = looks(e.state.doc), { tr } = e.state, other = open(b);
        expect(recordDifferences(tr, e.schema.nodeFromJSON(other.getJSON()), 'Ann', theirs)).toBe(changes);
        e.view.dispatch(tr);
        expect(revisions(e.state.doc).filter((r) => r.part).length > 0).toBe(changes);
        if (accept) e.commands.acceptRevisions(true); else e.commands.rejectRevisions(true);
        if (changes) expect(looks(e.state.doc)).toEqual(accept === theirs ? looks(other.state.doc) : before);
        expect(paragraphs(e)).toEqual(paragraphs(accept === theirs ? other : open(a)));
      };
      run(true);
      run(false);
    }
  });
});

const WORDS = ['alpha', 'beta', 'gamma'];
function edited(r: Rng, doc: any): any {
  const d = structuredClone(doc), texts: any[] = [];
  const walk = (n: any) => { if (n.type === 'text') texts.push(n); (n.content ?? []).forEach(walk); };
  walk(d);
  const parts: any[] = [];
  const tables = (n: any) => { if (/^table(?:Cell|Row)$/.test(n.type)) parts.push(n); (n.content ?? []).forEach(tables); };
  tables(d);
  for (const n of parts) if (r() < 0.2) n.attrs = { ...n.attrs, ...(n.type === 'tableRow' ? { rowHeight: 3 } : { backgroundColor: '#ABCDEF' }) };
  for (let k = int(r, 1, 3); k > 0; k--) {
    const roll = r(), body = d.content.filter((b: any) => b.type !== 'noteSection');
    // A block holding a note anchor stays: its note would be left without one.
    const free = body.filter((b: any) => !JSON.stringify(b).includes('noteRef'));
    if (roll < 0.4 && texts.length) { const t = pick(r, texts), w = t.text.split(' '); w[int(r, 0, w.length - 1)] = pick(r, WORDS); t.text = w.join(' ') || 'x'; }
    else if (roll < 0.55 && free.length && body.length > 1) d.content.splice(d.content.indexOf(pick(r, free)), 1);
    else if (roll < 0.7) d.content.splice(int(r, 0, body.length), 0, { type: 'paragraph', content: [{ type: 'text', text: pick(r, WORDS) }] });
    else if (roll < 0.85 && texts.length) { const t = pick(r, texts), bold = t.marks?.some((m: any) => m.type === 'bold'); t.marks = bold ? t.marks.filter((m: any) => m.type !== 'bold') : [...(t.marks ?? []), { type: 'bold' }]; }
    else if (free.length) { const b = pick(r, free); d.content.splice(d.content.indexOf(b), 0, structuredClone(b), { type: 'paragraph' }); }
  }
  return d;
}

// What comparing records: text, blocks, tables, notes, boxes and run formats. A link, bookmark
// or comment is no format, an index no change; a formula cell recomputes; a block's own format
// rides its paragraph mark, which joins the next block's (covered above).
function recorded(doc: any): any {
  const d = structuredClone(doc);
  const walk = (n: any) => {
    if (n.attrs?.formula) n.content = [];
    if (/^table/.test(n.type) && n.attrs) n.attrs = Object.fromEntries(['backgroundColor', 'verticalAlign', 'rowHeight', 'align', 'cellPadding'].filter((k) => n.attrs[k] != null).map((k) => [k, n.attrs[k]]));
    else if (n.attrs && 'revMark' in n.attrs) delete n.attrs;
    if (['bulletList', 'orderedList', 'columns'].includes(n.type)) delete n.attrs;
    if (n.marks) n.marks = n.marks.filter((m: any) => !['link', 'bookmark', 'comment'].includes(m.type));
    if (n.marks?.length === 0) delete n.marks;
    (n.content ?? []).forEach(walk);
  };
  walk(d);
  let last = d.content.length - 1;
  if (d.content[last]?.type === 'noteSection') last--;
  if (last > 0 && d.content[last].type === 'paragraph' && !d.content[last].content?.length) d.content.splice(last, 1);
  return d;
}

describe('comparing generated documents', () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('seed %i: accepting leads to the other, rejecting back', (seed) => {
    const r = mulberry32(seed);
    const settled = (json: any) => {
      json.content = json.content.filter((b: any) => b.type !== 'tableOfContents');
      const e = open(json);
      // What opening does a tick later: recount the cached caption numbers and citation labels.
      e.emit('create', { editor: e });
      e.commands.acceptRevisions(true);
      const out = e.getJSON();
      e.destroy();
      return out;
    };
    const mine = settled(genDoc(r)), file = settled(edited(r, mine));
    for (const theirs of [true, false]) {
      const e = open(mine), { tr } = e.state;
      recordDifferences(tr, e.schema.nodeFromJSON(file), 'Ann', theirs);
      e.view.dispatch(tr);
      const merged = e.getJSON();
      e.destroy();
      const settle = (accept: boolean) => {
        const x = open(merged);
        if (accept) x.commands.acceptRevisions(true); else x.commands.rejectRevisions(true);
        const out = x.getJSON();
        x.destroy();
        return recorded(out);
      };
      expect(settle(!theirs), 'back to this one').toEqual(recorded(mine));
      expect(settle(theirs), 'to the file').toEqual(recorded(file));
    }
  });
});
