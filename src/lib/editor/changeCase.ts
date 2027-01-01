// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { markupView } from '../storage/markup.svelte';
import { IN_WORD, changeCase, nextCase, type CaseChange } from '../utils/textCase';

// Format ▸ Change Case: rewrites the letters themselves, as both word processors do. The
// `caps` attribute (all caps, small caps) is a look and stays the character dialog's.
export { CASE_CHANGES, type CaseChange } from '../utils/textCase';

type Piece = { pos: number; len: number; marks: PmNode['marks'] };
// A textblock's readable text with the document position of each run; struck text (or
// inserted text the view hides) is not there, and an inline atom is one non-letter slot.
function blockText(node: PmNode, start: number): { text: string; pieces: Piece[] } {
  const unread = markupView().hideInsertions ? 'insertion' : 'deletion';
  let text = '';
  const pieces: Piece[] = [];
  node.forEach((child, offset) => {
    if (child.marks.some((m) => m.type.name === unread)) return;
    if (child.isText) { pieces.push({ pos: start + offset, len: child.text!.length, marks: child.marks }); text += child.text; }
    else { pieces.push({ pos: -1, len: 1, marks: child.marks }); text += '￼'; }
  });
  return { text, pieces };
}

// The word at a bare caret, as both word processors take it.
function wordAround(state: EditorState): { from: number; to: number } | null {
  const { $from } = state.selection;
  if (!$from.parent.isTextblock) return null;
  let a = $from.pos, b = a;
  const charAt = (p: number) => state.doc.textBetween(p, p + 1, undefined, '￼');
  const start = $from.start(), end = $from.end();
  while (a > start && IN_WORD.test(charAt(a - 1))) a--;
  while (b < end && IN_WORD.test(charAt(b))) b++;
  return a === b ? null : { from: a, to: b };
}

function langOf(node: PmNode): string | undefined {
  const l = node.attrs.lang;
  return typeof l === 'string' && l ? l : undefined;
}

/** The change as one transaction, or null where nothing changes. Each run keeps its marks;
 *  only the letters that differ are replaced, so recording strikes and inserts just those. */
export function caseTransaction(state: EditorState, mode: CaseChange | 'cycle'): Transaction | null {
  const word = state.selection.empty ? wordAround(state) : null;
  const ranges = word ? [word] : state.selection.empty ? [] : state.selection.ranges.map(({ $from, $to }) => ({ from: $from.pos, to: $to.pos })).sort((a, b) => a.from - b.from);
  const blocks: { node: PmNode; text: string; pieces: Piece[]; sel: { from: number; to: number } }[] = [];
  for (const sel of ranges) state.doc.nodesBetween(sel.from, sel.to, (node, pos) => {
    if (!node.isTextblock) return true;
    blocks.push({ node, ...blockText(node, pos + 1), sel });
    return false;
  });
  const within = (p: Piece, sel: { from: number; to: number }) => ({ lo: Math.max(sel.from, p.pos) - p.pos, hi: Math.min(sel.to, p.pos + p.len) - p.pos });
  let resolved: CaseChange;
  if (mode === 'cycle') {
    let sample = '';
    for (const b of blocks) {
      let at = 0;
      for (const p of b.pieces) {
        const { lo, hi } = within(p, b.sel);
        if (p.pos >= 0 && hi > lo) sample += b.text.slice(at + lo, at + hi);
        at += p.len;
      }
      sample += '\n';
    }
    resolved = nextCase(sample, blocks[0] ? langOf(blocks[0].node) : undefined);
  } else resolved = mode;
  const edits: { from: number; to: number; text: string; marks: PmNode['marks'] }[] = [];
  for (const b of blocks) {
    const lang = langOf(b.node);
    let at = 0;
    for (const p of b.pieces) {
      const base = at;
      at += p.len;
      if (p.pos < 0) continue;
      const { lo, hi } = within(p, b.sel);
      if (hi <= lo) continue;
      const old = b.text.slice(base + lo, base + hi);
      const now = changeCase(b.text, base + lo, base + hi, resolved, lang);
      if (now === old) continue;
      // Only the stretch that differs is rewritten.
      let a = 0, z = 0;
      while (a < old.length && a < now.length && old[a] === now[a]) a++;
      while (z < old.length - a && z < now.length - a && old[old.length - 1 - z] === now[now.length - 1 - z]) z++;
      edits.push({ from: p.pos + lo + a, to: p.pos + hi - z, text: now.slice(a, now.length - z), marks: p.marks });
    }
  }
  if (!edits.length) return null;
  const tr = state.tr;
  for (let k = edits.length - 1; k >= 0; k--) {
    const e = edits[k];
    if (e.text) tr.replaceWith(e.from, e.to, state.schema.text(e.text, e.marks));
    else tr.delete(e.from, e.to);
  }
  const sel = ranges[0];
  if (state.selection instanceof TextSelection && !state.selection.empty) tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(sel.from, -1), tr.mapping.map(sel.to, 1)));
  return tr;
}

/** Runs a case change on the editor's selection (the word at a bare caret). */
export function applyCase(editor: Editor, mode: CaseChange | 'cycle'): boolean {
  if (!editor.isEditable) return false;
  const tr = caseTransaction(editor.state, mode);
  if (tr) editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
  return !!tr;
}
