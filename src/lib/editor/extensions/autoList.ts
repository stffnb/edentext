// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, InputRule, markInputRule, type Editor } from '@tiptap/core';
import type { MarkType, Node as PMNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { findWrapping } from '@tiptap/pm/transform';
import { autoCorrect } from '../../storage/autoCorrect.svelte';
import { recordChanges } from '../../storage/trackChanges.svelte';
import { HORIZONTAL_LINE } from './paragraphBox';

// The two AutoCorrect options TipTap's own input rules would otherwise apply unasked:
// typed emphasis and typed list markers (`storage/autoCorrect.ts`, `emphasis`/`lists`).

// `*bold*` as Word sets it, `_italic_`, and Markdown's doubled `**bold**`/`__bold__`.
const SINGLE_STAR = /(?:^|\s)(\*(?!\s+\*)((?:[^*]+))\*(?!\s+\*))$/;
const SINGLE_UNDERSCORE = /(?:^|\s)(_(?!\s+_)((?:[^_]+))_(?!\s+_))$/;
const DOUBLE_STAR = /(?:^|\s)(\*\*(?!\s+\*\*)((?:[^*]+))\*\*(?!\s+\*\*))$/;
const DOUBLE_UNDERSCORE = /(?:^|\s)(__(?!\s+__)((?:[^_]+))__(?!\s+__))$/;

/** Bold's or Italic's typed forms, live only while the emphasis option is on. */
export function emphasisRules(kind: 'bold' | 'italic', type: MarkType): InputRule[] {
  return (kind === 'bold' ? [SINGLE_STAR, DOUBLE_STAR, DOUBLE_UNDERSCORE] : [SINGLE_UNDERSCORE]).map((find) => {
    const rule = markInputRule({ find, type });
    return new InputRule({ find, handler: (props) => (autoCorrect().emphasis ? rule.handler(props) : null) });
  });
}

// A typed list marker at a paragraph's start (`1.`, `1)`, `-`, `*`, `+`, `•`) and text after it.
const LIST_MARKER = /^(?:(\d{1,4})[.)]|([-*+•]))[ \t]+(?=\S)/;
const NO_LIST_IN = new Set(['listItem', 'note', 'textBox']);

/**
 * Enter in a paragraph opened by a list marker makes it the first item of a list, as
 * LibreOffice applies numbering: only once the paragraph is done, so "1. Januar" stays a
 * date until Enter. A list just before it of the same kind (and the next number) goes on.
 */
export function autoListOnEnter(editor: Editor): boolean {
  const { state } = editor;
  const { selection } = state;
  if (!autoCorrect().lists || !selection.empty) return false;
  const $from = selection.$from;
  const para = $from.parent;
  if (para.type.name !== 'paragraph') return false;
  for (let d = $from.depth - 1; d > 0; d--) if (NO_LIST_IN.has($from.node(d).type.name)) return false;
  const m = LIST_MARKER.exec(para.textBetween(0, para.content.size, undefined, '\ufffc'));
  if (!m || $from.parentOffset < m[0].length) return false;
  // While recording, only a marker typed as new text: a list stands outside the review,
  // so rejecting would leave one round text that was there (as the input rules do).
  if (recordChanges() && !allInserted(state.doc, $from.start(), $from.start() + m[0].length)) return false;
  const ordered = m[1] != null;
  const start = ordered ? Number(m[1]) : 1;
  const listType = state.schema.nodes[ordered ? 'orderedList' : 'bulletList'];
  if (!listType) return false;
  const tr = state.tr.delete($from.start(), $from.start() + m[0].length);
  const range = tr.doc.resolve(tr.mapping.map($from.start())).blockRange();
  const wrapping = range && findWrapping(range, listType, ordered && start !== 1 ? { start } : null);
  if (!range || !wrapping) return false;
  tr.wrap(range, wrapping);
  const before = tr.doc.resolve(range.start).nodeBefore;
  if (before?.type === listType && (!ordered || Number(before.attrs.start ?? 1) + before.childCount === start)) tr.join(range.start);
  editor.view.dispatch(tr);
  editor.commands.splitListItem('listItem');
  return true;
}

/**
 * Enter after a paragraph typed as three -, _ or = alone draws it as a rule line (thin, thick),
 * the caret below it. Three only and not before Enter: a longer row is a line to sign on.
 */
function ruleLineOnEnter(editor: Editor): boolean {
  const { state } = editor;
  const { $from, empty } = state.selection, para = $from.parent;
  if (!empty || !para.isTextblock || $from.parentOffset !== para.content.size) return false;
  const typed = /^(---|___|===)$/.exec(para.textBetween(0, para.content.size, undefined, '\ufffc'));
  if (!typed || !('borderBottom' in para.attrs) || $from.node(-1).type.name === 'listItem') return false;
  if (recordChanges() && !allInserted(state.doc, $from.start(), $from.end())) return false;
  const borderBottom = typed[1] === '---' ? HORIZONTAL_LINE : '1.5pt solid #000000';
  return editor.chain().command(({ tr }) => {
    // One undo gives the typed characters back.
    closeHistory(tr).delete($from.start(), $from.end()).setNodeMarkup($from.before(), undefined, { ...para.attrs, borderBottom });
    return true;
  }).splitBlock().run();
}

function allInserted(doc: PMNode, from: number, to: number): boolean {
  let all = true;
  doc.nodesBetween(from, to, (node) => {
    if (node.isInline) all &&= node.marks.some((mk) => mk.type.name === 'insertion');
    return !node.isInline;
  });
  return all;
}

// Enter over text reaching from one item into another opens a new item, as after deleting
// it: the lists' own split refuses such a selection, and a paragraph's would stay in the item.
function enterOverItems(editor: Editor): boolean {
  const { selection } = editor.state, { $from, $to, from, to } = selection;
  const inItem = (at: typeof $from) => at.depth > 1 && at.node(-1).type.name === 'listItem';
  if (!(selection instanceof TextSelection) || $from.sameParent($to) || !inItem($from) || !inItem($to)) return false;
  return editor.chain().command(({ tr }) => {
    tr.delete(from, to).setSelection(TextSelection.near(tr.doc.resolve(from)));
    return true;
  }).splitListItem('listItem').run();
}

export const AutoList = Extension.create({
  name: 'autoList',
  // Ahead of the lists' and the columns' own Enter.
  priority: 200,
  addKeyboardShortcuts() {
    return { Enter: ({ editor }) => ruleLineOnEnter(editor) || autoListOnEnter(editor) || enterOverItems(editor) };
  },
});
