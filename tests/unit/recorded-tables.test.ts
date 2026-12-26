// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Several recorded edits of a table in a row: no edit may pass without its record, and
// rejecting all gives the document back. Single edits stand in track-changes-invariants.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { cells, edit, open } from '../trackChangesCases';
import { closeEditors } from '../openEditors';
import { mulberry32 } from '../fuzzDoc';
import { revisions } from '../../src/lib/editor/extensions/trackChanges';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';

const grid = (...rows: string[][]) => `<p>top</p><table><tbody>${rows.map((row) =>
  `<tr>${row.map((c) => `<td${c.length > 1 ? ` colspan="${c.length}"` : ''}><p>${c}</p></td>`).join('')}</tr>`).join('')}</tbody></table><p>zum</p>`;
const PLAIN = grid(['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']);
const TITLE = grid(['abc'], ['d', 'e', 'f']);
const LOW = grid(['a', 'b', 'c'], ['d', 'e', 'f'], ['gh', 'i']);
// Thick around, thin inside.
let nth = 0;
const FRAMED = PLAIN.replace(/<td>/g, () => {
  const r = Math.floor(nth / 3), c = nth++ % 3;
  return `<td ${Object.entries({ top: !r, bottom: r === 2, left: !c, right: c === 2 }).map(([side, outer]) => `data-border-${side}="${outer ? '3pt' : '0.5pt'} solid #000000"`).join(' ')}>`;
});

type Act = (e: Editor) => unknown;
const over = (from: number, to: number, act: Act): Act => (e) => { cells(from, to)(e); return act(e); };
const at = (find: string, act: Act, to = ''): Act => (e) => {
  const pos = (text: string) => { let p = -1; e.state.doc.descendants((n, i) => { if (p < 0 && n.isText && n.text!.includes(text)) p = i + n.text!.indexOf(text); }); return p; };
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, pos(find), to ? pos(to) : pos(find))));
  return act(e);
};
const deleteRow: Act = (e) => e.commands.deleteRow();
const deleteColumn: Act = (e) => e.commands.deleteColumn();
const type: Act = (e) => e.commands.insertContent('new');
const paste = (html: string): Act => (e) => e.view.pasteHTML(html, new Event('paste') as ClipboardEvent);
const CELLS = '<table><tbody><tr><td><p>P</p></td><td><p>Q</p></td></tr><tr><td><p>R</p></td><td><p>S</p></td></tr></tbody></table>';

// Widths are filled in as columns come and go; a new list draws its own id.
const shape = (e: Editor) => JSON.parse(JSON.stringify(e.getJSON(), (k, v) => (k === 'colwidth' || k === 'id' ? undefined : v)));

async function record(html: string, steps: Act[]) {
  const lost = vi.spyOn(console, 'error').mockImplementation(() => {});
  const e = open(html), before = shape(e);
  setRecordChanges(true);
  await edit(e, steps);
  setRecordChanges(false);
  const errors = lost.mock.calls.map(String);
  lost.mockRestore();
  const recorded = e.getJSON();
  e.commands.acceptRevisions(true);
  const accepted = e.state.doc.textContent;
  e.commands.setContent(recorded);
  e.commands.rejectRevisions(true);
  return { before, errors, accepted, rejected: shape(e) };
}

afterEach(() => { setRecordChanges(false); closeEditors(); });

describe('recorded edits of a table', () => {
  it.each<[string, string, Act[], string]>([
    ['a column, then the rows under a merged title', TITLE, [at('d', deleteColumn), at('e', deleteRow)], 'topabczum'],
    ['a column, then every old row beside a new one', PLAIN, [at('a', deleteColumn), at('h', (e) => e.commands.addRowAfter()), over(0, 8, deleteRow)], 'topzum'],
    ['a struck row again, its column struck since', TITLE, [at('d', deleteRow), over(2, 2, deleteColumn), over(1, 3, deleteRow)], 'topabczum'],
    ['a column with new text in a merged cell of it', LOW, [over(1, 2, deleteColumn), at('gh', type), at('a', deleteColumn)], 'topnewghzum'],
    ['text typed into a struck column', PLAIN, [at('b', deleteColumn), at('e', type)], 'topacdnewfgizum'],
    ['cells pasted past the edge', PLAIN, [at('i', paste(CELLS))], 'topabcdefghPQRSzum'],
    ['cells pasted over a new column', grid(['a', 'b'], ['d', 'e']), [at('a', (e) => e.commands.addColumnAfter()), at('a', paste(CELLS))], 'topPQbRSezum'],
    ['a list item pasted at the start of a cell', PLAIN, [at('e', paste('<ul><li><p>new</p></li></ul>'))], 'topabcdnewefghizum'],
    ['a table pasted over a selection out of the table', LOW, [at('i', paste(`${CELLS}<p>new</p>`), 'um')], 'topabcdefghPQRSnewum'],
    ['rows and columns at the edges of a framed table', FRAMED, [at('i', (e) => e.commands.addRowAfter()), at('i', (e) => e.commands.addColumnAfter()), at('a', deleteRow), at('d', deleteColumn)], 'topefhizum'],
  ])('%s', async (_name, html, steps, accepted) => {
    const run = await record(html, steps);
    expect(run.errors).toEqual([]);
    expect(run.rejected).toEqual(run.before);
    expect(run.accepted).toBe(accepted);
  });

  const MERGED = '<p>top</p><table><tbody><tr><td colspan="2"><p>ab</p></td><td><p>c</p></td></tr><tr><td rowspan="2"><p>dg</p></td><td><p>e</p></td><td><p>f</p></td></tr><tr><td><p>h</p></td><td><p>i</p></td></tr></tbody></table><p>zum</p>';
  const fill = (color: string): Act => (e) => e.commands.setCellAttribute('backgroundColor', color);
  // Name, table, edits, the parts recorded.
  it.each<[string, string, Act[], string[]]>([
    ['a cell shaded twice', PLAIN, [at('a', fill('#ff0000')), at('a', fill('#00ff00'))], ['cell']],
    ['several cells shaded', PLAIN, [over(0, 4, fill('#ff0000'))], ['cell']],
    ['a shading taken back', PLAIN, [at('a', fill('#ff0000')), at('a', fill(null as never))], []],
    ['a row height', PLAIN, [at('d', (e) => e.commands.updateAttributes('tableRow', { rowHeight: 80 }))], ['row']],
    ['a table style', PLAIN, [at('d', (e) => e.commands.updateAttributes('table', { tableStyle: 'TableGrid', align: 'center' }))], ['table']],
    ['a header row', PLAIN, [at('a', (e) => e.commands.toggleHeaderRow())], ['cell']],
    ['a shaded cell of a new row', PLAIN, [at('a', (e) => e.commands.addRowAfter()), over(3, 3, fill('#ff0000'))], []],
    ['cells pasted over one across columns', MERGED, [at('ab', paste(CELLS))], ['cell']],
    ['cells pasted over one across rows', MERGED, [at('dg', paste(CELLS))], ['cell']],
  ])('the format of %s', async (_name, html, steps, parts) => {
    const e = open(html), before = shape(e);
    setRecordChanges(true);
    await edit(e, steps);
    setRecordChanges(false);
    const edited = shape(e), formats = revisions(e.state.doc).filter((r) => r.kind === 'formatChange');
    expect([...new Set(formats.map((r) => r.part))]).toEqual(parts);
    e.view.dispatch(closeHistory(e.state.tr));
    e.commands.rejectRevisions(true);
    expect(shape(e)).toEqual(before);
    e.commands.undo();
    expect(shape(e)).toEqual(edited);
  });

  it('a cell of several shaded at once settles alone by its selection', async () => {
    const e = open(PLAIN);
    setRecordChanges(true);
    await edit(e, [at('a', fill('#ff0000')), at('i', fill('#00ff00'))]);
    setRecordChanges(false);
    at('a', (x) => x.commands.rejectRevisions(false))(e);
    const fills: string[] = [];
    e.state.doc.descendants((n) => { if (n.attrs.backgroundColor) fills.push(n.textContent + n.attrs.backgroundColor); });
    expect(fills).toEqual(['i#00ff00']);
    expect(revisions(e.state.doc).map((r) => r.part)).toEqual(['cell']);
  });

  it('any order of rows, columns, cells and typing', async () => {
    const r = mulberry32(4), pick = (n: number) => Math.floor(r() * n);
    const acts: (() => Act)[] = [
      () => type, () => (e) => e.commands.splitBlock(), () => (e) => e.commands.addRowAfter(), () => (e) => e.commands.addColumnBefore(),
      () => deleteRow, () => deleteColumn, () => (e) => e.commands.deleteSelection(),
      () => (e) => { cells(0, 0)(e); return paste(CELLS)(e); },
    ];
    for (let run = 0; run < 60; run++) {
      const html = [PLAIN, TITLE, LOW][run % 3], names: number[] = [];
      const steps = Array.from({ length: 2 + pick(5) }, (): Act => {
        const kind = pick(acts.length), act = acts[kind](), [a, b, caret] = [r(), r(), r() < 0.5];
        names.push(kind);
        return (e) => {
          let count = 0;
          e.state.doc.descendants((n) => { if (n.type.spec.tableRole === 'cell') count++; });
          if (!count) return;
          const from = Math.floor(a * count);
          cells(from, caret ? from : Math.floor(b * count))(e);
          if (caret) e.view.dispatch(e.state.tr.setSelection(TextSelection.near(e.state.doc.resolve(e.state.selection.from))));
          act(e);
        };
      });
      const { before, errors, rejected } = await record(html, steps);
      expect(errors, `run ${run}: ${names}`).toEqual([]);
      expect(rejected, `run ${run}: ${names}`).toEqual(before);
      closeEditors();
    }
  });
});
