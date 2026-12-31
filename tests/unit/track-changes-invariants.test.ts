// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What recording promises, for every kind of edit: accepting all gives what the same edit
// gives unrecorded, rejecting all gives the document back.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import { NodeSelection } from '@tiptap/pm/state';
import { deleteCellSelection } from '@tiptap/pm/tables';
import { zoneExtensions } from '../../src/lib/editor/extensions';
import { BLOCK_FORMAT_CASES, dragFrame, framed, CASES, FOLLOWING_CASES, LIST_FIT_CASES, HANDED_CASES, FORMAT_CASES, LIST_CASES, MOVE_CASES, OWN_BLOCK_CASES, REBUILD_CASES, CELL_CASES, REPLACE_CASES, TABLE_CASES, THREE, cells, del, edit, enter, open, select, type } from '../trackChangesCases';
import { closeEditors } from '../openEditors';
import { FRAME_PLACED, paintOrder } from '../../src/lib/editor/frameOrder';
import { closeGroup } from '../../src/lib/editor/undo';
import { MOVING, revisions, settledDoc, shownRange } from '../../src/lib/editor/extensions/trackChanges';
import { commentDraft, comments } from '../../src/lib/editor/extensions/comment';
import { deriveFilename } from '../../src/lib/storage/documentName';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { searchKey } from '../../src/lib/editor/extensions/searchReplace';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';

// A file always states column widths; what a removed column leaves of them is the same
// edit. A new note or box draws its own id.
const shape = (e: Editor) => JSON.parse(JSON.stringify(e.getJSON(), (k, v) => (k === 'colwidth' || k === 'id' ? undefined : v)));

const unranked = (e: Editor) => JSON.parse(JSON.stringify(e.getJSON(), (k, v) => (k === 'zIndex' ? undefined : v)));

const FORMATS: [string, (doc: any) => Promise<unknown>][] = [
  ['DOCX', async (doc) => importDocx(await buildDocx(doc, DEFAULT_MARGINS)).content],
  ['ODT', async (doc) => importOdt(await buildOdt(doc, DEFAULT_MARGINS)).content],
];

const TABLE = '<table><tbody><tr><td><p>a1</p></td><td><p>b1</p></td></tr><tr><td><p>a2</p></td><td><p>b2</p></td></tr></tbody></table><p>tail</p>';
const GRID = '<table><tbody><tr><td><p>a</p></td><td><p>b</p></td><td><p>c</p></td></tr><tr><td><p>d</p></td><td><p>e</p></td><td><p>f</p></td></tr></tbody></table><p>tail</p>';
type Act = (e: Editor) => unknown;

afterEach(() => { setRecordChanges(false); return closeEditors(); });

describe('a comment being written', () => {
  // "one two three", with "two" selected.
  const writing = () => {
    const e = open('<p>one two three</p>');
    e.commands.setTextSelection({ from: 5, to: 8 });
    e.commands.startCommentDraft();
    return e;
  };

  it.each<[string, (e: Editor) => void, string | null]>([
    ['stands where it was opened', () => {}, 'two'],
    ['follows an edit before it', (e) => { e.commands.insertContentAt(1, 'zero '); }, 'two'],
    ['survives the caret moving away', (e) => { e.commands.setTextSelection(1); }, 'two'],
    ['ends with its text', (e) => { e.commands.deleteRange({ from: 4, to: 9 }); }, null],
    ['ends when cancelled', (e) => { e.commands.cancelCommentDraft(); }, null],
  ])('%s', (_name, step, quote) => {
    const e = writing();
    step(e);
    expect(commentDraft(e.state)?.quote ?? null).toBe(quote);
    expect(comments(e.state.doc)).toEqual([]);
    expect(e.commands.submitCommentDraft({ author: 'A', text: 'first\nsecond' })).toBe(quote !== null);
    expect(comments(e.state.doc).map((c) => [c.quote, c.text])).toEqual(quote ? [[quote, 'first\nsecond']] : []);
    expect(commentDraft(e.state)).toBeNull();
  });

  it.each<[string, string, (e: Editor) => void, string]>([
    ['text', '<p>one two three</p>', (e) => { e.commands.setTextSelection({ from: 5, to: 8 }); }, 'one twoZ three'],
    ['cells', TABLE, (e) => { cells(0, 1)(e); }, 'a1b1Za2b2tail'],
  ])('is followed by the caret behind the commented %s', (_name, html, select, typed) => {
    const e = open(html);
    select(e);
    e.commands.startCommentDraft();
    e.commands.submitCommentDraft({ author: 'A', text: 'x' });
    e.view.dispatch(e.state.tr.insertText('Z'));
    expect(e.state.doc.textContent).toBe(typed);
  });

  it('leaves the history alone until it is added, then is one step', () => {
    const e = writing();
    const before = e.getJSON();
    e.commands.cancelCommentDraft();
    expect(e.can().undo()).toBe(false);
    e.commands.startCommentDraft();
    e.commands.submitCommentDraft({ author: 'A', text: 'x' });
    e.commands.undo();
    expect(e.getJSON()).toEqual(before);
    expect(e.can().undo()).toBe(false);
  });
});

describe('one\'s own new blocks deleted again', () => {
  it.each(OWN_BLOCK_CASES)('%s', async (_name, html, steps) => {
    const e = open(html), before = e.getJSON();
    setRecordChanges(true);
    await edit(e, steps);
    setRecordChanges(false);
    expect(e.getJSON()).toEqual(before);
    expect(revisions(e.state.doc)).toEqual([]);
  });
});

describe('recording keeps its promise', () => {
  it.each(CASES)('%s', async (_name, html, steps) => {
    const plain = open(html);
    await edit(plain, steps);
    const start = open(html).getJSON();

    setRecordChanges(true);
    const accepted = open(html);
    await edit(accepted, steps);
    const recorded = accepted.getJSON();
    expect(revisions(accepted.state.doc).length).toBeGreaterThan(0);
    setRecordChanges(false);

    const rejected = open(recorded);
    rejected.commands.rejectRevisions(true);
    expect(rejected.getJSON()).toEqual(start);
    for (const [format, through] of FORMATS) {
      // Removing a cover takes the body's page break off, a paragraph format change; ODF holds
      // no old values for it, so rejecting there cannot bring the break back.
      const reread = open(await through(recorded));
      reread.commands.rejectRevisions(true);
      if (format !== 'ODT' || _name !== 'a cover page removed') expect(reread.getJSON(), `${format}, rejected`).toEqual(open(await through(start)).getJSON());
      const rereadAccepted = open(await through(recorded));
      rereadAccepted.commands.acceptRevisions(true);
      expect(rereadAccepted.getJSON(), `${format}, accepted`).toEqual(open(await through(plain.getJSON())).getJSON());
    }

    accepted.commands.acceptRevisions(true);
    expect(accepted.getJSON()).toEqual(plain.getJSON());
  });

  // A dialog, a recognizer or the assistant sends several edits before anything can wait.
  it('edits sent one right after another are recorded as with a pause between them', async () => {
    const bare = (e: Editor) => JSON.stringify(e.getJSON(), (k, v) => (['id', 'date', 'moveId'].includes(k) ? undefined : v));
    setRecordChanges(true);
    for (const [name, html, steps] of [...CASES, ...TABLE_CASES, ...CELL_CASES, ...LIST_CASES, ...MOVE_CASES, ...REPLACE_CASES]) {
      const more: Act[] = [...steps, (e) => { e.commands.insertContent('more'); }];
      const paused = open(html), together = open(html);
      await edit(paused, more);
      for (const step of more) step(together);
      expect(bare(together), name).toBe(bare(paused));
      paused.destroy(); together.destroy();
    }
  });

  it('Delete over empty cells of a table just inserted leaves them as they are, and the table goes whole', async () => {
    const lost = vi.spyOn(console, 'error').mockImplementation(() => {});
    setRecordChanges(true);
    const e = open('<p>text</p>');
    await edit(e, [(x) => select(x, 1), (x) => x.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: false })]);
    const held = e.getJSON();
    await edit(e, [cells(2, 3), (x) => deleteCellSelection(x.state, x.view.dispatch)]);
    expect(e.getJSON()).toEqual(held);
    await edit(e, [cells(2, 3), (x) => x.commands.deleteSelection()]);
    expect(e.getJSON()).toEqual(held);
    await edit(e, [cells(0, 3), (x) => x.commands.deleteColumn()]);
    expect(e.state.doc.textContent).toBe('text');
    expect(revisions(e.state.doc)).toEqual([]);
    expect(lost).not.toHaveBeenCalled();
    lost.mockRestore();
  });

  // Struck and new paragraph marks across list levels, `-` and `+`, with what the joined item holds.
  it.each([
    ['an item\'s end before an item with a sub-list', '<ol><li>one-</li><li>two<ul><li>under</li></ul></li><li>three</li></ol>'],
    ['a sub-item\'s end before an item with two sub-lists', '<ol><li>one<ul><li>sub-</li></ul></li><li>two<ol start="4"><li>under</li></ol><ul><li>dot</li></ul></li></ol>'],
    ['an item\'s end before its sub-item with a sub-list', '<ol><li>one-<ul><li>sub<ol><li>deep</li></ol></li><li>next</li></ul></li></ol>'],
    ['text before an item with a sub-list, and a list before text', '<p>text-</p><ol><li>item<ol><li>under</li></ol></li><li>last-</li></ol><p>tail</p>'],
    ['several in a row', '<ol><li>one<ul><li>a<ol><li>b-</li></ol></li><li>c-</li></ul></li><li>two-<ol><li>x-</li><li>y<ul><li>z</li></ul></li></ol></li></ol>'],
    ['new marks between struck ones', '<ol><li>one<ul><li>sub-</li></ul></li><li>two+<ol><li>under-</li><li>last</li></ol></li></ol>'],
  ])('list levels through ODT twice: %s', async (_name, html) => {
    const doc = open(html).getJSON();
    let id = 0;
    const mark = (n: any) => {
      const kind = /[-+]$/.exec(n.content?.[0]?.text ?? '')?.[0];
      if (kind) {
        n.content[0].text = n.content[0].text.slice(0, -1);
        n.attrs = { ...n.attrs, revMark: { [kind === '-' ? 'deletion' : 'insertion']: { id: `r${++id}`, author: 'A', date: '2026-01-01T00:00:00' } } };
      }
      n.content?.forEach(mark);
    };
    mark(doc);
    // The blocks with their lists and marks, whatever ids a save gives the changes.
    const shape = (n: any): unknown => n.text ?? [n.type, n.attrs?.start ?? 1, Object.keys(n.attrs?.revMark ?? {}), (n.content ?? []).map(shape)];
    const once = await FORMATS[1][1](doc), twice = await FORMATS[1][1](open(once).getJSON());
    expect(shape(open(once).getJSON())).toEqual(shape(open(doc).getJSON()));
    expect(shape(open(twice).getJSON())).toEqual(shape(open(doc).getJSON()));
  });

  it.each(FORMAT_CASES)('%s', async (_name, html, steps) => {
    const plain = open(html);
    await edit(plain, steps);
    setRecordChanges(true);
    const e = open(html);
    await edit(e, steps);
    expect(revisions(e.state.doc).map((r) => r.kind)).toEqual(['formatChange']);
    setRecordChanges(false);
    const recorded = e.getJSON(), start = open(html).getJSON();
    const rejected = open(recorded);
    rejected.commands.rejectRevisions(true);
    expect(rejected.getJSON()).toEqual(start);
    for (const [format, through] of FORMATS) {
      const reread = open(await through(recorded));
      expect(revisions(reread.state.doc).map((r) => r.kind), format).toContain('formatChange');
      reread.commands.rejectRevisions(true);
      // ODF holds no old values: rejecting there drops the run's direct formatting.
      if (format === 'DOCX') expect(reread.getJSON(), `${format}, rejected`).toEqual(open(await through(start)).getJSON());
      else expect(revisions(reread.state.doc)).toEqual([]);
      const taken = open(await through(recorded));
      taken.commands.acceptRevisions(true);
      expect(taken.getJSON(), `${format}, accepted`).toEqual(open(await through(plain.getJSON())).getJSON());
    }
    e.commands.acceptRevisions(true);
    expect(e.getJSON()).toEqual(plain.getJSON());
  });

  it.each(FOLLOWING_CASES)('%s', async (_name, html, steps) => {
    const plain = open(html), start = open(html).getJSON();
    await edit(plain, steps);
    setRecordChanges(true);
    const e = open(html);
    await edit(e, steps);
    const recorded = e.getJSON();
    const settled = (act: Act) => { const o = open(recorded); act(o); return o.getJSON(); };
    const each = (o: Editor, accept: boolean, last: boolean) => {
      for (let list; (list = revisions(o.state.doc)).length;) o.commands[accept ? 'acceptRevision' : 'rejectRevision'](list.at(last ? -1 : 0)!.id);
    };
    expect(settled((o) => o.commands.rejectRevisions(true)), 'all rejected').toEqual(start);
    expect(settledDoc(e.state.doc, false).toJSON(), 'rejected without an editor').toEqual(start);
    expect(settled((o) => o.commands.acceptRevisions(true)), 'all accepted').toEqual(plain.getJSON());
    for (const last of [false, true]) {
      expect(settled((o) => each(o, false, last)), `each rejected, last first: ${last}`).toEqual(start);
      expect(settled((o) => each(o, true, last)), `each accepted, last first: ${last}`).toEqual(plain.getJSON());
    }
    e.commands.rejectRevisions(true);
    e.commands.undo();
    expect(e.getJSON(), 'undone').toEqual(recorded);
    e.commands.redo();
    expect(e.getJSON(), 'redone').toEqual(start);
  });

  it.each(BLOCK_FORMAT_CASES)('%s', async (_name, html, steps) => {
    const plain = open(html);
    await edit(plain, steps);
    setRecordChanges(true);
    const e = open(html);
    await edit(e, steps);
    expect(revisions(e.state.doc).map((r) => r.kind)).toEqual(['formatChange']);
    setRecordChanges(false);
    const recorded = e.getJSON(), start = open(html).getJSON();
    const rejected = open(recorded);
    rejected.commands.rejectRevisions(true);
    expect(rejected.getJSON()).toEqual(start);
    for (const [format, through] of FORMATS) {
      const reread = open(await through(recorded));
      expect(revisions(reread.state.doc).map((r) => r.kind)).toEqual(['formatChange']);
      reread.commands.rejectRevisions(true);
      expect(reread.getJSON(), `${format}, rejected`).toEqual(open(await through(start)).getJSON());
      const taken = open(await through(recorded));
      taken.commands.acceptRevisions(true);
      expect(taken.getJSON(), `${format}, accepted`).toEqual(open(await through(plain.getJSON())).getJSON());
    }
    e.commands.acceptRevisions(true);
    expect(e.getJSON()).toEqual(plain.getJSON());
  });

  it.each(LIST_CASES)('%s', async (_name, html, steps) => {
    const plain = open(html);
    await edit(plain, steps);
    setRecordChanges(true);
    const e = open(html);
    await edit(e, steps);
    expect(revisions(e.state.doc).map((r) => r.kind)).toContain('formatChange');
    expect(revisions(e.state.doc).every((r) => r.kind === 'formatChange')).toBe(true);
    setRecordChanges(false);
    const recorded = e.getJSON();
    const rejected = open(recorded);
    rejected.commands.rejectRevisions(true);
    expect(rejected.getJSON()).toEqual(open(html).getJSON());
    for (const [format, through] of FORMATS) {
      const reread = open(await through(recorded));
      expect(revisions(reread.state.doc).length).toBeGreaterThan(0);
      reread.commands.rejectRevisions(true);
      // A list style the document lacks: ODT drops its name, the record of the old list keeps it.
      const named = (e: Editor) => JSON.parse(JSON.stringify(e.getJSON()).replaceAll('"Named"', 'null'));
      expect(named(reread), `${format}, rejected`).toEqual(named(open(await through(open(html).getJSON()))));
      const taken = open(await through(recorded));
      taken.commands.acceptRevisions(true);
      expect(taken.getJSON(), `${format}, accepted`).toEqual(open(await through(plain.getJSON())).getJSON());
    }
    e.commands.acceptRevisions(true);
    expect(e.getJSON()).toEqual(plain.getJSON());
  });

  it.each(MOVE_CASES)('%s', async (_name, html, steps) => {
    const plain = open(html);
    await edit(plain, steps);
    setRecordChanges(true);
    const e = open(html);
    await edit(e, steps);
    setRecordChanges(false);
    const moved = revisions(e.state.doc);
    expect(moved.map((r) => r.moved)).toEqual([true, true]);
    expect(moved[0].moveId).toBe(moved[1].moveId);
    const recorded = e.getJSON();
    // One half settles the pair.
    const rejected = open(recorded);
    rejected.commands.rejectRevision(moved[1].id);
    expect(rejected.getJSON()).toEqual(open(html).getJSON());
    for (const [format, through] of FORMATS) {
      const reread = open(await through(recorded));
      const halves = revisions(reread.state.doc);
      expect(halves.every((r) => r.moved), format).toBe(true);
      expect(new Set(halves.map((r) => r.moveId)).size, format).toBe(1);
      reread.commands.acceptRevision(halves[0].id);
      // The struck original of a frame has a rank of its own in the file.
      expect(unranked(reread), `${format}, accepted`).toEqual(unranked(open(await through(plain.getJSON()))));
      const back = open(await through(recorded));
      back.commands.rejectRevision(halves[0].id);
      expect(back.getJSON(), `${format}, rejected`).toEqual(open(await through(open(html).getJSON())).getJSON());
    }
    e.commands.acceptRevision(moved[0].id);
    expect(e.getJSON()).toEqual(plain.getJSON());
  });

  it.each([...CASES, ...FORMAT_CASES, ...MOVE_CASES])('a comment stays on the change through ODT: %s', async (_name, html, steps) => {
    setRecordChanges(true);
    const e = open(html);
    await edit(e, steps);
    setRecordChanges(false);
    const start = revisions(e.state.doc);
    for (const r of start) e.commands.commentRevision(r.id, 'first\nsecond');
    const pending = e.getJSON();
    expect(revisions(e.state.doc).map((r) => r.comment)).toEqual(start.map(() => 'first\nsecond'));
    expect(revisions(open(await FORMATS[1][1](pending)).state.doc).every((r) => r.comment === 'first\nsecond')).toBe(true);
    // Taken off, nothing but the change is left.
    for (const r of start) e.commands.commentRevision(r.id, '');
    expect(revisions(e.state.doc).map((r) => [r.id, r.comment])).toEqual(start.map((r) => [r.id, undefined]));
  });

  // A header goes through both files by its own path: the same promise, there.
  // A zone has no chapters, so the navigator's cases stay in the body.
  it.each(CASES.filter(([name]) => !/navigator|cover page|hidden by/.test(name)))('in a header: %s', async (_name, html, steps) => {
    const zone = (content: unknown, live = false) => {
      const element = document.body.appendChild(document.createElement('div'));
      return new Editor({ element, extensions: zoneExtensions('', live), content: (typeof content === 'string' && content.startsWith('{') ? JSON.parse(content) : content) as string });
    };
    const plain = zone(html);
    await edit(plain, steps);
    setRecordChanges(true);
    const e = zone(html, true);
    await edit(e, steps);
    expect(revisions(e.state.doc).length).toBeGreaterThan(0);
    setRecordChanges(false);
    const recorded = e.getJSON(), start = zone(html).getJSON();
    const body = open('<p>body</p>').getJSON() as any;
    const hf = (header: unknown) => ({ header, footer: null, pageCount: 1 }) as any;
    const files: [string, (doc: unknown) => Promise<unknown>][] = [
      ['DOCX', async (doc) => importDocx(await buildDocx(body, DEFAULT_MARGINS, 'portrait', hf(doc))).header],
      ['ODT', async (doc) => importOdt(await buildOdt(body, DEFAULT_MARGINS, 'portrait', hf(doc))).header],
    ];
    for (const [format, through] of files) {
      const rejected = zone(await through(recorded));
      expect(revisions(rejected.state.doc).length, format).toBeGreaterThan(0);
      rejected.commands.rejectRevisions(true);
      expect(rejected.getJSON(), `${format}, rejected`).toEqual(zone(await through(start)).getJSON());
      const accepted = zone(await through(recorded));
      accepted.commands.acceptRevisions(true);
      expect(accepted.getJSON(), `${format}, accepted`).toEqual(zone(await through(plain.getJSON())).getJSON());
    }
  });

  it('a format put back leaves no change, and the first record stands', async () => {
    setRecordChanges(true);
    const e = open(THREE);
    await edit(e, [(ed) => select(ed, 2, 4), (ed) => ed.commands.setBold(), (ed) => ed.commands.unsetBold()]);
    expect(revisions(e.state.doc)).toEqual([]);
    await edit(e, [(ed) => ed.commands.setBold(), (ed) => ed.commands.setItalic()]);
    e.commands.rejectRevisions(true);
    expect(e.getJSON()).toEqual(open(THREE).getJSON());
  });

  it('formatting the own insertion is no change of its own', async () => {
    setRecordChanges(true);
    const e = open(THREE);
    await edit(e, [(ed) => select(ed, 3), (ed) => ed.commands.insertContent('new'), (ed) => select(ed, 3, 6), (ed) => ed.commands.setBold()]);
    expect(revisions(e.state.doc).map((r) => r.kind)).toEqual(['insertion']);
  });

  it.each(TABLE_CASES)('%s', async (_name, html, steps) => {
    const plain = open(html);
    await edit(plain, steps);
    setRecordChanges(true);
    const e = open(html);
    await edit(e, steps);
    const recorded = e.getJSON();
    expect(revisions(e.state.doc)).toHaveLength(1);
    setRecordChanges(false);
    const rejected = open(recorded);
    rejected.commands.rejectRevisions(true);
    expect(rejected.getJSON()).toEqual(open(html).getJSON());
    for (const [format, through] of FORMATS) {
      const reread = open(await through(recorded));
      expect(revisions(reread.state.doc), `${format}, read`).toHaveLength(1);
      reread.commands.rejectRevisions(true);
      expect(shape(reread), `${format}, rejected`).toEqual(shape(open(await through(open(html).getJSON()))));
      const rereadAccepted = open(await through(recorded));
      rereadAccepted.commands.acceptRevisions(true);
      expect(shape(rereadAccepted), `${format}, accepted`).toEqual(shape(open(await through(plain.getJSON()))));
    }
    e.commands.acceptRevisions(true);
    expect(shape(e)).toEqual(shape(plain));
  });

  it.each<[string, boolean, (e: Editor) => unknown, number]>([
    ['Enter at a heading start', true, (e) => e.commands.splitBlock(), 2],
    ['clearing the block type', true, (e) => e.commands.clearNodes(), 1],
    ['clearing the block type, not recording', false, (e) => e.commands.clearNodes(), 1],
  ])('a block keeps what is recorded on it: %s', async (_name, recording, act, marks) => {
    const rev = { id: 'x', author: 'Other', date: '2026-05-06T07:08:00Z' };
    const e = open({ type: 'doc', content: [
      { type: 'heading', attrs: { level: 1, revMark: { insertion: rev } }, content: [{ type: 'text', text: 'head' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'tail' }] }] });
    setRecordChanges(recording);
    await edit(e, [(ed) => select(ed, 1), act]);
    setRecordChanges(false);
    expect(e.getJSON().content!.filter((b) => b.attrs?.revMark)).toHaveLength(marks);
    e.commands.rejectRevisions(true);
    expect(e.getJSON().content!.map((b) => b.content?.[0].text)).toEqual(['headtail']);
  });

  it('a page break left behind by Enter is no change of the second half', async () => {
    const e = open('<h1>Head</h1><p>tail</p>');
    e.commands.setPageBreakBefore();
    const start = e.getJSON();
    setRecordChanges(true);
    await edit(e, [(ed) => select(ed, 3), (ed) => ed.commands.splitBlock()]);
    setRecordChanges(false);
    expect(revisions(e.state.doc).map((r) => r.kind)).toEqual(['insertion']);
    e.commands.rejectRevisions(true);
    expect(e.getJSON()).toEqual(start);
  });

  it('a row gathers its own text, not what the same author did elsewhere at that moment', () => {
    const rev = (id: string) => ({ id, author: 'A', date: '2026-05-06T07:08:00Z' });
    const ins = (id: string, text: string) => ({ type: 'text', text, marks: [{ type: 'insertion', attrs: rev(id) }] });
    const para = (...content: object[]) => ({ type: 'paragraph', content });
    const table = (id: string, text: string) => ({ type: 'table', content: [{ type: 'tableRow', attrs: { revMark: { insertion: rev(id) } },
      content: [{ type: 'tableCell', content: [para(ins(`${id}t`, text))] }] }] });
    const e = open({ type: 'doc', content: [para(ins('a', 'far')), para({ type: 'text', text: 'between' }), table('b', 'x'), para({ type: 'text', text: 'between' }), table('c', 'y'), para(ins('d', 'far'))] });
    expect(revisions(e.state.doc).map((r) => r.text)).toEqual(['far', 'x', 'y', 'far']);
    e.commands.acceptRevision(revisions(e.state.doc)[1].id);
    expect(revisions(e.state.doc)).toHaveLength(3);
  });

  it('typing over a selection through a table takes no column along', async () => {
    const html = '<table><tbody><tr><td><p>a1</p></td><td><p>b1</p></td></tr><tr><td><p>a2</p></td><td><p>b2</p></td></tr></tbody></table><p>t</p>';
    setRecordChanges(true);
    const e = open(html);
    await edit(e, [(ed) => select(ed, 5, 19), (ed) => ed.view.dispatch(ed.state.tr.insertText('z'))]);
    setRecordChanges(false);
    const rejected = open(e.getJSON());
    rejected.commands.rejectRevisions(true);
    expect(rejected.getJSON()).toEqual(open(html).getJSON());
    e.commands.acceptRevisions(true);
    expect(e.state.doc.textContent).toContain('b2');
  });

  it('a struck row someone typed into stays', async () => {
    setRecordChanges(true);
    const e = open('<table><tbody><tr><td><p>a1</p></td></tr><tr><td><p>a2</p></td></tr></tbody></table><p>t</p>');
    await edit(e, [(ed) => select(ed, 5), (ed) => ed.commands.deleteRow(), (ed) => select(ed, 5), (ed) => ed.commands.insertContent('new')]);
    setRecordChanges(false);
    e.commands.acceptRevisions(true);
    expect(e.state.doc.textContent).toContain('new');
    expect(revisions(e.state.doc)).toEqual([]);
  });

  it.each([...LIST_FIT_CASES, ...HANDED_CASES])('%s', async (_name, html, steps) => {
    setRecordChanges(true);
    const e = open(html);
    await edit(e, steps);
    setRecordChanges(false);
    const rejected = open(e.getJSON());
    rejected.commands.rejectRevisions(true);
    expect(rejected.getJSON()).toEqual(open(html).getJSON());
    e.commands.acceptRevisions(true);
    expect(revisions(e.state.doc)).toEqual([]);
  });

  it.each([...REPLACE_CASES, ...CELL_CASES])('%s', async (_name, html, steps) => {
    const plain = open(html);
    await edit(plain, steps);
    setRecordChanges(true);
    const e = open(html);
    await edit(e, steps);
    const recorded = e.getJSON();
    setRecordChanges(false);
    const rejected = open(recorded);
    rejected.commands.rejectRevisions(true);
    expect(rejected.getJSON()).toEqual(open(html).getJSON());
    e.commands.acceptRevisions(true);
    expect(revisions(e.state.doc)).toEqual([]);
    expect(shape(e)).toEqual(shape(plain));
  });

  it('a figure typed over stays aligned right, recorded or not, and undo takes it back in one step', async () => {
    for (const recording of [false, true]) {
      setRecordChanges(recording);
      const e = open('<table><tbody><tr><td><p style="text-align:right">1,200</p></td><td><p>b</p></td></tr></tbody></table><p>t</p>'), before = e.getJSON();
      await edit(e, [cells(0, 0), type('9')]);
      const cell = e.state.doc.firstChild!.firstChild!.firstChild!;
      expect([cell.childCount, cell.firstChild!.attrs.textAlign]).toEqual([1, 'right']);
      e.commands.undo();
      expect(e.getJSON()).toEqual(before);
      setRecordChanges(false);
    }
  });

  it.each([false, true])('puts a table over selected cells, the caret in it (recording: %s)', async (recording) => {
    const html = `<table><tbody><tr><td><p>${'long '.repeat(20)}</p></td><td><p>b</p></td></tr></tbody></table><p>t</p>`;
    const e = open(html), before = shape(e);
    setRecordChanges(recording);
    await edit(e, [cells(0, 1), (ed) => ed.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: false })]);
    setRecordChanges(false);
    const { $from } = e.state.selection;
    expect(Array.from({ length: $from.depth + 1 }, (_, d) => $from.node(d).type.name).filter((n) => n === 'table')).toHaveLength(2);
    if (recording) e.commands.rejectRevisions(true); else e.commands.undo();
    expect(shape(e)).toEqual(before);
  });

  // [cells, first and last selected], what the letters typed look like.
  it.each([
    ['a bold cell', '<td><p><strong>0,00</strong></p></td>', [0, 0], ['bold']],
    ['a header cell', '<th><p><strong>0,00</strong></p></th>', [0, 0], ['bold']],
    ['a cell of several formats', '<td><p><em>a</em><strong>b</strong></p></td>', [0, 0], ['italic']],
    ['a plain cell', '<td><p>a<strong>b</strong></p></td>', [0, 0], []],
    ['several cells', '<td><p><strong>a</strong></p></td><td><p><strong>b</strong></p></td>', [0, 1], ['bold']],
  ] as const)('text typed over %s keeps the format of the first character', async (_, row, [from, to], want) => {
    for (const recording of [false, true]) {
      const e = open(`<table><tbody><tr>${row}</tr></tbody></table><p>t</p>`), before = shape(e);
      setRecordChanges(recording);
      const type = (text: string) => (ed: Editor) => {
        const { view } = ed, { $from, $to } = view.state.selection, plain = () => view.state.tr.insertText(text);
        if (!view.someProp('handleTextInput', (f) => f(view, $from.pos, $to.pos, text, plain))) view.dispatch(plain());
        return true;
      };
      const at: number[] = [];
      e.state.doc.descendants((n, pos) => { if (/^table(Cell|Header)$/.test(n.type.name)) at.push(pos); });
      const select = (ed: Editor) => ed.commands.setCellSelection({ anchorCell: at[from], headCell: at[to] });
      await edit(e, [select, type('N'), type('e')]);
      setRecordChanges(false);
      const typed: string[][] = [];
      e.state.doc.descendants((n) => { if (n.isText && /N|e/.test(n.text!)) typed.push(n.marks.map((m) => m.type.name).filter((m) => m !== 'insertion')); });
      expect(typed, `recording ${recording}`).toEqual([[...want]]);
      if (recording) e.commands.rejectRevisions(true); else while (e.commands.undo());
      expect(shape(e)).toEqual(before);
    }
  });

  it('letters typed after Delete keep the format of the text, recorded or not, and rejecting them leaves none', async () => {
    const bold = (e: Editor, text: string) => { let out: unknown = null; e.state.doc.descendants((n) => { if (n.isText && n.text === text) out = n.marks.some((m) => m.type.name === 'bold'); }); return out; };
    const letter = (ed: Editor) => {
      const { view } = ed, { $from, $to } = view.state.selection, plain = () => view.state.tr.insertText('N');
      if (!view.someProp('handleTextInput', (f) => f(view, $from.pos, $to.pos, 'N', plain))) view.dispatch(plain());
      return true;
    };
    const html = '<table><tbody><tr><td><p><strong>x</strong></p></td><td><p>y</p></td></tr></tbody></table><p>t</p>';
    for (const recording of [false, true]) {
      const e = open(html);
      setRecordChanges(recording);
      await edit(e, [cells(0, 0), (x) => deleteCellSelection(x.state, x.view.dispatch), letter]);
      expect(bold(e, 'N'), `recording ${recording}`).toBe(true);
      setRecordChanges(false);
      if (recording) e.commands.rejectRevisions(true); else while (e.commands.undo());
      expect(shape(e)).toEqual(shape(open(html)));
    }
    // Text of one's own taken back or rejected in a block that was empty.
    for (const last of [(x: Editor) => x.commands.rejectRevisions(true), (x: Editor) => x.view.dispatch(x.state.tr.delete(1, 4))]) {
      const e = open('<p></p><p>t</p>'), before = e.getJSON();
      setRecordChanges(true);
      await edit(e, [(x) => x.commands.insertContentAt(1, '<strong>new</strong>'), last]);
      setRecordChanges(false);
      e.commands.rejectRevisions(true);
      expect(e.getJSON()).toEqual(before);
    }
  });

  it('goes on typing in the cell it began in, over cells one has just written', async () => {
    const e = open('<table><tbody><tr><td><p>x</p></td><td><p>y</p></td></tr></tbody></table><p>tail</p>');
    setRecordChanges(true);
    await edit(e, [(ed) => ed.commands.insertContentAt(3, 'first '), cells(0, 1),
      ...['N', 'e', 'w'].map((c) => (ed: Editor) => { ed.view.dispatch(ed.state.tr.insertText(c)); return true; })]);
    setRecordChanges(false);
    expect(e.state.doc.textBetween(0, e.state.doc.content.size, '|')).toMatch(/\|yNew\|tail$/);
  });

  it('records a note put over a selection into a table', async () => {
    const lost = vi.spyOn(console, 'error');
    const html = '<p>head</p><table><tbody><tr><td><p>a1</p></td></tr><tr><td><p>a2long</p></td></tr></tbody></table><p>tail</p>';
    setRecordChanges(true);
    const e = open(html);
    await edit(e, [(ed) => select(ed, 3, 21), (ed) => ed.commands.insertNote('footnote')]);
    const recorded = e.getJSON();
    setRecordChanges(false);
    expect(lost.mock.calls.filter(([m]) => String(m).startsWith('Recording would lose'))).toEqual([]);
    lost.mockRestore();
    const rejected = open(recorded);
    rejected.commands.rejectRevisions(true);
    expect(rejected.getJSON()).toEqual(open(html).getJSON());
  });

  it.each<[string, (e: Editor) => unknown]>([
    ['note', (e) => e.commands.insertNote('footnote')],
    ['text box', (e) => e.commands.insertTextBox()],
  ])('a deleted %s comes back and goes', async (_name, insert) => {
    const e = open(THREE);
    await edit(e, [(ed) => select(ed, 3), insert]);
    const start = e.getJSON();
    const end = 3 + e.state.doc.child(0).child(1).nodeSize;
    setRecordChanges(true);
    await edit(e, del(2, end + 1));
    const recorded = e.getJSON();
    setRecordChanges(false);
    for (const [, through] of [['here', async (d: unknown) => d], ...FORMATS] as typeof FORMATS) {
      const rejected = open(await through(recorded));
      rejected.commands.rejectRevisions(true);
      expect(shape(rejected)).toEqual(shape(open(await through(start))));
      const accepted = open(await through(recorded));
      accepted.commands.acceptRevisions(true);
      expect(accepted.getJSON().content?.[0].content?.map((n) => n.type)).toEqual(['text']);
    }
  });

  // No file holds a paragraph mark in front of a table: the split itself survives only here.
  it('a table splitting a paragraph goes with the split', async () => {
    setRecordChanges(true);
    const e = open(THREE);
    await edit(e, [(ed) => select(ed, 9), (ed) => ed.commands.insertTable({ rows: 1, cols: 1, withHeaderRow: false })]);
    expect(revisions(e.state.doc)).toHaveLength(1);
    setRecordChanges(false);
    e.commands.rejectRevisions(true);
    expect(e.getJSON()).toEqual(open(THREE).getJSON());
  });

  it('one typed passage over a paragraph break is one change', async () => {
    setRecordChanges(true);
    const e = open('<p>x</p>');
    await edit(e, [(ed) => select(ed, 2), (ed) => ed.commands.insertContent('one'), (ed) => ed.commands.splitBlock(), (ed) => ed.commands.insertContent('two')]);
    expect(revisions(e.state.doc).map((r) => r.text)).toEqual(['one\ntwo']);
  });

  it('taking back the own paragraph break leaves nothing recorded', async () => {
    setRecordChanges(true);
    const e = open('<p>abcd</p>');
    await edit(e, [(ed) => select(ed, 3), (ed) => ed.commands.splitBlock(), (ed) => ed.commands.joinBackward()]);
    expect(revisions(e.state.doc)).toEqual([]);
    expect(e.getJSON()).toEqual(open('<p>abcd</p>').getJSON());
  });

  it('a paragraph style leaves the recorded mark alone', async () => {
    setRecordChanges(true);
    const e = open(THREE);
    await edit(e, [...del(5, 7), (ed) => select(ed, 2), (ed) => ed.commands.setParagraphStyle('Heading 1')]);
    expect(e.state.doc.firstChild!.attrs.revMark?.deletion).toBeTruthy();
    expect(e.state.doc.firstChild!.attrs.styleName).toBe('Heading 1');
  });

  it('a settled copy is what accepting or rejecting gives', async () => {
    setRecordChanges(true);
    const e = open(THREE);
    await edit(e, del(3, 9));
    const [doc, accepted] = [e.state.doc, open(e.getJSON())];
    setRecordChanges(false);
    accepted.commands.acceptRevisions(true);
    expect(settledDoc(doc, true).toJSON()).toEqual(accepted.getJSON());
    expect(settledDoc(doc, false).toJSON()).toEqual(open(THREE).getJSON());
  });

  it.each(REBUILD_CASES)('nothing to record: %s', async (_name, html, steps) => {
    const plain = open(html);
    await edit(plain, steps);
    setRecordChanges(true);
    const e = open(html);
    await edit(e, steps);
    expect(revisions(e.state.doc)).toEqual([]);
    expect(shape(e)).toEqual(shape(plain));
  });

  // What the merge took in goes with its change; all else stays, however the cells lay.
  it.each<[string, string, Act[], boolean, string]>([
    ['a struck row', TABLE, [(x) => select(x, 19), (x) => x.commands.deleteRow(), cells(0, 2)], true, 'a1b1'],
    ['a struck row above', TABLE, [(x) => select(x, 5), (x) => x.commands.deleteRow(), cells(0, 2)], true, 'a2b2'],
    ['a struck column on the right', TABLE, [(x) => select(x, 10), (x) => x.commands.deleteColumn(), cells(0, 1)], true, 'a1a2'],
    ['a struck column on the left', TABLE, [(x) => select(x, 5), (x) => x.commands.deleteColumn(), cells(0, 1)], true, 'b1b2'],
    ['two struck columns', GRID, [cells(0, 1), (x) => x.commands.deleteColumn(), cells(0, 1)], true, 'cf'],
    ['a cell of struck text', TABLE, [(x) => select(x, 4, 6), (x) => x.commands.deleteSelection(), cells(0, 1)], true, 'b1a2b2'],
    ['a new column on the left', TABLE, [(x) => select(x, 5), (x) => x.commands.addColumnBefore(), cells(0, 1)], false, 'a1b1a2b2'],
    ['a new column on the right', TABLE, [(x) => select(x, 5), (x) => x.commands.addColumnAfter(), cells(0, 1)], false, 'a1b1a2b2'],
    ['a new row', TABLE, [(x) => select(x, 5), (x) => x.commands.addRowBefore(), cells(0, 2)], false, 'a1b1a2b2'],
    ['a cell of new text', TABLE, [(x) => select(x, 6), (x) => x.commands.insertContent('n'), cells(0, 1)], false, 'a1b1a2b2'],
  ])('merging cells with %s', async (_name, html, steps, accepting, left) => {
    setRecordChanges(true);
    const e = open(html);
    await edit(e, [...steps, (x) => x.commands.mergeCells()]);
    const recorded = e.getJSON();
    setRecordChanges(false);
    const inTable = (x: Editor) => x.state.doc.firstChild!.type.name === 'table' ? x.state.doc.firstChild! : null;
    const letters = (x: Editor) => [...(inTable(x)?.textContent ?? '')].sort();
    const emptyBeside = (x: Editor) => {
      let extra = 0;
      inTable(x)!.descendants((n) => { if (n.type.spec.tableRole === 'cell' && n.childCount > 1) n.forEach((b) => { if (!b.textContent) extra++; }); });
      return extra;
    };
    for (const [format, through] of [['here', async (doc: unknown) => doc], ...FORMATS] as typeof FORMATS) {
      const settled = open(await through(recorded));
      if (accepting) settled.commands.acceptRevisions(true); else settled.commands.rejectRevisions(true);
      expect(letters(settled), format).toEqual([...left].sort());
      expect(emptyBeside(settled), format).toBe(0);
      expect(revisions(settled.state.doc), format).toEqual([]);
    }
  });

  it.each([['an item with text', 12], ['an empty item', 7]])('Backspace at the start of %s', async (_name, at) => {
    setRecordChanges(true);
    const html = at === 7 ? '<ul><li><p>a</p></li><li><p></p></li></ul><p>t</p>' : '<ul><li><p>one</p></li><li><p>two</p></li></ul><p>t</p>';
    const e = open(html);
    await edit(e, [(x) => select(x, at === 7 ? 8 : at), (x) => x.commands.joinItemBackward()]);
    expect(revisions(e.state.doc)).toHaveLength(1);
    e.commands.rejectRevisions(true);
    expect(e.getJSON()).toEqual(open(html).getJSON());
  });

  it.each([
    ['struck text', '<p>1. text</p>', (e: Editor) => { select(e, 1, 3); e.commands.deleteSelection(); }, 3, ' '],
    // A typed list marker waits for Enter (autoList.ts); so does the rule line's.
    ['text that was there', '<p>--</p>', () => {}, 3, '-'],
  ])('typing leaves alone %s', async (_name, html, before, at, typed) => {
    setRecordChanges(true);
    const e = open(html);
    await edit(e, [before, (x) => select(x, at), (x) => x.view.someProp('handleTextInput', (f) => f(x.view, at, at, typed)) || x.commands.insertContent(typed),
      (x) => { if (typed === '-') x.view.someProp('handleKeyDown', (f) => f(x.view, new KeyboardEvent('keydown', { key: 'Enter' }))); }]);
    expect(e.state.doc.firstChild!.type.name).toBe('paragraph');
    expect(e.state.doc.firstChild!.attrs.borderBottom).toBeNull();
    expect(e.getText()).toContain(typed === ' ' ? ' ' : '---');
    e.commands.rejectRevisions(true);
    expect(e.getJSON()).toEqual(open(html).getJSON());
  });

  it('rejecting brings a lifted item back to its sub-list', async () => {
    setRecordChanges(true);
    const html = '<p>x</p><ul><li><p>one</p><ul><li><p>sub</p></li></ul></li></ul><p>t</p>';
    const e = open(html);
    await edit(e, [(x) => select(x, 6), (x) => x.commands.liftListItem('listItem')]);
    e.commands.rejectRevisions(true);
    expect(e.getJSON()).toEqual(open(html).getJSON());
  });

  it('typing over a paragraph and an item with a sub-list rejects whole', async () => {
    setRecordChanges(true);
    const html = '<p>aa</p><ul><li><p>one</p><ul><li><p>sub</p></li></ul></li><li><p>two</p></li></ul><p>t</p>';
    const e = open(html);
    await edit(e, [(x) => select(x, 2, 9), (x) => x.commands.insertContent('n')]);
    e.commands.rejectRevisions(true);
    expect(e.getJSON()).toEqual(open(html).getJSON());
  });

  it('a block coming in whole leaves the next one its mark', async () => {
    setRecordChanges(true);
    const e = open('<p>aa</p><p>bb</p>');
    const rev = { insertion: { id: 'x', author: 'Other', date: '2026-05-06T07:08:00Z' } };
    const block = e.schema.nodes.paragraph.create({ revMark: rev }, e.schema.text('new'));
    await edit(e, [(x) => x.view.dispatch(x.state.tr.insert(4, block))]);
    expect(e.state.doc.child(2).attrs.revMark).toBeNull();
  });

  it('typing over blocks and a browser rebuilding a list item is text', async () => {
    setRecordChanges(true);
    const html = '<p>head</p><ul><li><p>one</p><ul><li><p>sub</p></li></ul></li></ul><p>t</p>';
    const e = open(html);
    select(e, 1, 9);
    await edit(e, [(x) => x.view.dispatch(x.state.tr.replace(0, 9, new Slice(Fragment.from(e.schema.nodes.bulletList.create(null, e.schema.nodes.listItem.create(null, e.schema.nodes.paragraph.create(null, e.schema.text('x'))))), 0, 3)))]);
    e.commands.rejectRevisions(true);
    expect(e.getJSON()).toEqual(open(html).getJSON());
  });

  it('Delete at a struck paragraph mark leaves it struck', async () => {
    setRecordChanges(true);
    const e = open(THREE);
    await edit(e, [(x) => select(x, 7), (x) => x.commands.joinBackward()]);
    const marks = revisions(e.state.doc).length;
    const error = console.error;
    const errors: unknown[] = [];
    console.error = (m) => errors.push(m);
    await edit(e, [(x) => select(x, 5), (x) => x.commands.joinForward()]);
    console.error = error;
    expect(errors).toEqual([]);
    expect(revisions(e.state.doc)).toHaveLength(marks);
    e.commands.rejectRevisions(true);
    expect(e.getJSON()).toEqual(open(THREE).getJSON());
  });

  it('striking one\'s own Enter keeps a page break', async () => {
    setRecordChanges(true);
    const html = '<p>aa</p><h1 data-page-break-before="page">Head</h1><p>tail</p>';
    const e = open(html);
    await edit(e, [(x) => select(x, 5), (x) => x.commands.insertContent('new'), (x) => x.commands.splitBlock(), (x) => select(x, 2, 15), (x) => x.commands.deleteSelection()]);
    e.commands.rejectRevisions(true);
    expect(e.getJSON()).toEqual(open(html).getJSON());
  });

  it('a paragraph before an empty one can become a list', () => {
    for (const [html, at] of [['<p>a</p><p></p>', 1], ['<p></p><p>c</p>', 1]] as const) {
      const e = open(html);
      select(e, at);
      expect(e.commands.toggleBulletList()).toBe(true);
      expect(e.state.doc.firstChild!.type.name).toBe('bulletList');
    }
  });

  it('a list a paragraph joins stays what it was', () => {
    const e = open('<p>more</p><ul data-list-style-name="Named"><li><p>one</p></li></ul>');
    select(e, 2);
    e.commands.toggleBulletList();
    expect(e.state.doc.firstChild!.attrs.listStyleName).toBe('Named');
    expect(e.state.doc.firstChild!.childCount).toBe(2);
  });

  it('a block split in two hands its mark to the second half', async () => {
    setRecordChanges(true);
    const e = open(THREE);
    await edit(e, [...del(5, 7), ...enter(3)]);
    setRecordChanges(false);
    e.commands.rejectRevisions(true);
    expect(e.getJSON()).toEqual(open(THREE).getJSON());
  });
});

// Struck text waits to go: whatever reads the document reads it as gone.
describe('struck text is not there', () => {
  const NUMS = '<table><tbody><tr><td><p>10</p></td></tr><tr><td><p>20</p></td></tr><tr><td><p></p></td></tr></tbody></table><p>tail</p>';
  const struck = async (html: string, from: number, to: number) => {
    setRecordChanges(true);
    const e = open(html);
    await edit(e, del(from, to));
    setRecordChanges(false);
    return e;
  };
  const texts = (e: Editor) => { const o: string[] = []; e.state.doc.descendants((n) => { if (n.isTextblock) o.push(n.textContent); return !n.isTextblock; }); return o; };
  const find = (e: Editor, term: string) => {
    e.commands.setSearch({ term, matchCase: false, wholeWord: false, useRegex: false });
    return searchKey.getState(e.state)!.matches.length;
  };

  it('a formula does not count it', async () => {
    const e = await struck(NUMS, 4, 5);
    await edit(e, [(ed) => select(ed, 20), (ed) => ed.commands.setCellFormula('=SUM(A1:A2)')]);
    await new Promise((r) => setTimeout(r));
    expect(texts(e)[2]).toBe('20');
  });

  it('a selection and a file name do not read it', async () => {
    const e = await struck('<h1>old new</h1><p>t</p>', 1, 5);
    expect(shownRange(e.state.doc, 1, 8)).toBe('new');
    expect(shownRange(e.state.doc, 1, 5)).toBe('old ');
    expect(deriveFilename(e.getJSON())).toBe('new.odt');
  });

  it('typing does not read it', async () => {
    const e = await struck('<p>foo bar. now</p><p>t</p>', 5, 9);
    select(e, 13);
    e.view.someProp('handleTextInput', (f) => f(e.view, 13, 13, ' ', () => e.state.tr));
    expect(e.state.doc.firstChild!.textContent).not.toContain('Now');
  });

  it('a sort does not read it', async () => {
    const e = await struck('<table><tbody><tr><td><p>xb</p></td></tr><tr><td><p>a</p></td></tr></tbody></table><p>t</p>', 4, 5);
    await edit(e, [(ed) => select(ed, 4), (ed) => ed.commands.sortTable({ keys: [{ column: 0, type: 'text', descending: true }], headerRow: false })]);
    expect(texts(e)[0]).toBe('xb');
  });

  it('a search reads past it and leaves it', async () => {
    const e = await struck('<p>aXXb foo</p><p>t</p>', 2, 4);
    expect(find(e, 'xx')).toBe(0);
    expect(find(e, 'ab')).toBe(1);
    setRecordChanges(true);
    await edit(e, [(ed) => ed.commands.replaceAll('q')]);
    setRecordChanges(false);
    const rejected = open(e.getJSON()), accepted = open(e.getJSON());
    rejected.commands.rejectRevisions(true);
    accepted.commands.acceptRevisions(true);
    expect(texts(rejected)[0]).toBe('aXXb foo');
    expect(texts(accepted)[0]).toBe('q foo');
  });

  it.each([
    ['part of a selection', 1, 5, 'ab'],
    ['all of a selection', 2, 4, 'XX'],
  ])('a copy leaves it out: %s', async (_name, from, to, text) => {
    const e = await struck('<p>aXXb</p><p>t</p>', 2, 4);
    const { dom } = e.view.serializeForClipboard(e.state.doc.slice(from, to));
    const pasted = open('<p></p>');
    pasted.view.pasteHTML(dom.innerHTML, new Event('paste') as ClipboardEvent);
    expect(texts(pasted)[0]).toBe(text);
    expect(revisions(pasted.state.doc)).toEqual([]);
  });
});

describe('around a recorded edit', () => {
  it.each(['acceptRevisions', 'rejectRevisions'] as const)('%s straight after it is an undo step of its own', (settle) => {
    const e = open('<p>one two three</p>');
    setRecordChanges(true);
    e.commands.insertContentAt({ from: 5, to: 8 }, 'new');
    const recorded = e.getJSON();
    e.commands[settle](true);
    expect(revisions(e.state.doc)).toEqual([]);
    e.commands.undo();
    expect(e.getJSON()).toEqual(recorded);
  });

  it.each(['acceptRevisions', 'rejectRevisions'] as const)('%s is undone whole on a moved text box', async (settle) => {
    const e = open(framed('textBox', { wrap: 'left' }));
    setRecordChanges(true);
    await edit(e, [dragFrame('textBox', 'three')]);
    const recorded = e.getJSON();
    e.commands[settle](true);
    e.commands.undo();
    expect(e.getJSON()).toEqual(recorded);
  });

  // Three frames beside the text, lowest first; what the edit leaves of them, as they are painted.
  const piled = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'word ' }] },
    { type: 'paragraph', content: ['low', 'mid', 'top'].map((alt) => ({ type: 'image', attrs: { src: 'data:,', width: 80, height: 40, wrap: 'left', alt } })) },
    { type: 'paragraph', content: [{ type: 'text', text: 'last' }] },
  ] };
  const named = (e: Editor, alt: string) => { let at = -1; e.state.doc.descendants((n, pos) => { if (n.attrs.alt === alt) at = pos; }); return at; };
  const painted = (e: Editor) => paintOrder(e.state.doc, named(e, 'low')).map((p) => e.state.doc.nodeAt(p)!.attrs.alt);
  const picked = (e: Editor, alt: string, to: number, copy = false) => {
    e.commands.setNodeSelection(named(e, alt));
    const { tr, selection } = e.state, node = e.state.doc.nodeAt(selection.from)!;
    if (!copy) tr.deleteSelection().setMeta(MOVING, true);
    const at = tr.mapping.map(to);
    tr.insert(at, copy ? node.type.create({ ...node.attrs, alt: 'new' }) : node);
    e.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)).setMeta(FRAME_PLACED, true));
  };
  it.each<[string, Act, string[]]>([
    ['a frame moved on keeps its place in the pile', (e) => picked(e, 'low', e.state.doc.content.size - 1), ['low', 'mid', 'top']],
    ['a frame moved back keeps its place in the pile', (e) => picked(e, 'top', 1), ['low', 'mid', 'top']],
    ['a frame copied lies on top', (e) => picked(e, 'low', 1, true), ['low', 'mid', 'top', 'new']],
    ['a frame pasted over text lies on top', (e) => {
      const frame = e.schema.nodes.image.create({ src: 'data:,', width: 80, height: 40, wrap: 'left', alt: 'new' });
      const { tr } = e.state;
      e.view.dispatch(tr.replaceWith(1, 5, frame).setMeta('paste', true).setMeta('uiEvent', 'paste'));
    }, ['low', 'mid', 'top', 'new']],
  ])('%s, and with it accepted or rejected', async (_name, act, order) => {
    for (const settle of [null, 'acceptRevisions', 'rejectRevisions'] as const) {
      const e = open(JSON.stringify(piled));
      if (settle) setRecordChanges(true);
      await edit(e, [act]);
      if (settle) { expect(revisions(e.state.doc).length).toBeGreaterThan(0); e.commands[settle](true); }
      expect(painted(e)).toEqual(settle === 'rejectRevisions' ? ['low', 'mid', 'top'] : order);
      setRecordChanges(false);
    }
  });

  it('a slow drag is one undo step of its own', async () => {
    const e = open(framed('image', { wrap: 'inline' }));
    setRecordChanges(true);
    const group = {}, start = Date.now();
    e.view.dispatch(e.state.tr.insertText('typed ', 1).setTime(start));
    const typed = e.getJSON();
    for (const [i, to] of ['three', 'four'].entries()) {
      const pos = named(e, ''), node = e.state.doc.nodeAt(pos)!, tr = e.state.tr.setTime(start + i * 2000);
      let at = -1;
      e.state.doc.descendants((n, p) => { if (n.text === to) at = p; });
      tr.delete(pos, pos + 1);
      tr.insert(tr.mapping.map(at), node).setMeta(MOVING, true).setMeta('composition', group);
      if (!i) closeGroup(tr);
      e.view.dispatch(tr);
    }
    expect(revisions(e.state.doc).length).toBeGreaterThan(1);
    e.commands.undo();
    expect(e.getJSON()).toEqual(typed);
  });

  it('a selected object given another size is no change', () => {
    const e = open('<p>a <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="80" height="40"> b</p>');
    setRecordChanges(true);
    let at = 0;
    e.state.doc.descendants((n, pos) => { if (n.type.name === 'image') at = pos; });
    e.commands.setNodeSelection(at);
    e.view.dispatch(e.state.tr.setNodeMarkup(at, undefined, { ...e.state.doc.nodeAt(at)!.attrs, width: 160 }));
    expect(revisions(e.state.doc)).toEqual([]);
    expect(e.state.doc.nodeAt(at)?.attrs.width).toBe(160);
  });
});
