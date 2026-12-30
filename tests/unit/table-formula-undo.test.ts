// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Undo beside a table that counts: the sums are recounted outside the history, and every
// step taken back or done again must still find the document as it was at that step.
import { describe, it, expect } from 'vitest';
import { Editor, type JSONContent } from '@tiptap/core';
import type { Transaction } from '@tiptap/pm/state';
import { extensions } from '../../src/lib/editor/extensions';
import { closeGroup } from '../../src/lib/editor/undo';

const para = (text: string): JSONContent => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
const cell = (text: string, formula: string | null = null): JSONContent => ({ type: 'tableCell', attrs: { formula }, content: [para(text)] });
const row = (...content: JSONContent[]): JSONContent => ({ type: 'tableRow', content });
const doc: JSONContent = { type: 'doc', content: [
  para('Offer'),
  { type: 'table', content: [
    row(cell('2'), cell('5'), cell('10', 'A1*B1')),
    row(cell('3'), cell('7'), cell('99.5')),
    row(cell(''), cell('Total'), cell('109.5', 'SUM(ABOVE)')),
  ] },
  para('Signed'),
] };

const placeOf = (ed: Editor, text: string): number => {
  let at = -1;
  ed.state.doc.descendants((n, pos) => { if (at < 0 && n.isText && n.text === text) at = pos; });
  return at;
};

function play(...edits: ((ed: Editor, tr: Transaction) => Transaction | void)[]) {
  const ed = new Editor({ extensions, content: doc });
  const states = [ed.getJSON()];
  for (const edit of edits) {
    const tr = ed.state.tr;
    const made = edit(ed, tr);
    if (made) { closeGroup(made); ed.view.dispatch(made); }
    states.push(ed.getJSON());
  }
  for (const state of states.slice(0, -1).reverse()) { ed.commands.undo(); expect(ed.getJSON()).toEqual(state); }
  for (const state of states.slice(1)) { ed.commands.redo(); expect(ed.getJSON()).toEqual(state); }
}

describe('undo beside table formulas', () => {
  it('finds text written below the table after a sum grew and shrank', () => {
    play(
      (ed, tr) => tr.insertText(' by Ada', placeOf(ed, 'Signed') + 6),
      (ed, tr) => tr.insertText('2000', placeOf(ed, '2'), placeOf(ed, '2') + 1),
      (ed, tr) => tr.insertText('Quote', placeOf(ed, 'Offer'), placeOf(ed, 'Offer') + 5),
      (ed, tr) => tr.insertText('0.1', placeOf(ed, '5'), placeOf(ed, '5') + 1),
    );
  });

  it('brings back what a cell held before its formula', () => {
    play(
      (ed) => { ed.commands.setTextSelection(placeOf(ed, '99.5')); ed.commands.setCellFormula('A2*B2'); },
      (ed, tr) => tr.insertText('300', placeOf(ed, '3'), placeOf(ed, '3') + 1),
      (ed) => { ed.commands.setTextSelection(placeOf(ed, 'Total')); ed.commands.setCellFormula('SUM(ABOVE)'); },
    );
  });
});
