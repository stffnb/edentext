// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, InputRule, markInputRule, type Editor } from '@tiptap/core';
import type { MarkType, Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import { findWrapping } from '@tiptap/pm/transform';
import { autoCorrect } from '../../storage/autoCorrect.svelte';
import { recordChanges } from '../../storage/trackChanges.svelte';
import { effectiveListLevel } from '../../styles/listStyles';
import { formatOrdinal, numAffixes, orderedTypeDef, type OrderedListType } from '../../utils/orderedListTypes';
import { closeGroup, inStep } from '../undo';
import { isLabelless, listNumberAt, listStyleSheet } from './listStyle';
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

// A typed list marker at a paragraph's start (`1.`, `1)`, `(1)`, `a)`, `(a)`, `-`, `*`, `+`, `•`)
// and text after it.
const LIST_MARKER = /^(?:(\d{1,4})\.|(\(?)(?:(\d{1,4})|([a-z]{1,2}))\)|[-*+•])[ \t]+(?=\S)/;
const NO_LIST_IN = new Set(['listItem', 'note', 'textBox']);

type TypedNumber = { type: OrderedListType; prefix: string; format: '1' | 'a'; value: number };

function typedNumber(m: RegExpExecArray): TypedNumber | null {
  const [, plain, prefix, digits, letters] = m;
  if (plain != null) return { type: 'decimal', prefix: '', format: '1', value: Number(plain) };
  if (digits != null) return { type: 'decimal-paren', prefix, format: '1', value: Number(digits) };
  if (letters == null) return null;
  return { type: 'lower-alpha-paren', prefix, format: 'a', value: [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 96, 0) };
}

// Whether the list ending at `end` shows this label around the number before this one.
function goesOn(state: EditorState, list: PMNode, end: number, typed: TypedNumber): boolean {
  const sheet = listStyleSheet(state);
  const level = effectiveListLevel(list.attrs, true, sheet.list[list.attrs.listStyleName as string], 1);
  const def = orderedTypeDef(level.chainTop ?? level.listStyleType);
  const label = numAffixes(level, def);
  if (level.kind !== 'number' || def.numFormat.replace('aa', 'a') !== typed.format) return false;
  if (label.prefix.trim() !== typed.prefix || label.suffix.trim() !== orderedTypeDef(typed.type).numSuffix) return false;
  let last = -1;
  list.forEach((item, offset) => { if (!isLabelless(item)) last = end - list.nodeSize + 1 + offset + 1; });
  return last >= 0 && listNumberAt(state.doc, last, sheet)?.shown === formatOrdinal(typed.value - 1, typed.format);
}

// The nearest numbered list before `$from`'s paragraph in the same parent, with its end:
// the one a continued list counts on from.
function listBefore($from: ResolvedPos): { list: PMNode; end: number } | null {
  const parent = $from.node(-1);
  let end = $from.before();
  for (let i = $from.index(-1) - 1; i >= 0; i--) {
    const list = parent.child(i);
    if (list.type.name === 'orderedList') return { list, end };
    end -= list.nodeSize;
  }
  return null;
}

/**
 * Enter in a paragraph opened by a list marker makes it the first item of a list, as
 * LibreOffice applies numbering: only once the paragraph is done, so "1. Januar" stays a
 * date until Enter. A list before it with the same label and the number before goes on, past
 * a picture or text between them too; else a letter or a pair of brackets starts one at 1 or a alone, so "(2024) …" and "(i) …" stay text.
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
  const typed = typedNumber(m);
  const listType = state.schema.nodes[typed ? 'orderedList' : 'bulletList'];
  if (!listType) return false;
  const before = state.doc.resolve($from.before()).nodeBefore;
  const near = typed && listBefore($from);
  const counted = near && goesOn(state, near.list, near.end, typed) ? near : null;
  const joins = typed ? counted?.end === $from.before() : before?.type === listType;
  if (typed && !counted && (typed.prefix || typed.format === 'a') && typed.value !== 1) return false;
  const attrs = counted ? { ...counted.list.attrs, start: typed!.value, continueNumbering: true } : typed && {
    ...(typed.value !== 1 && { start: typed.value }),
    ...(typed.type !== 'decimal' && { listStyleType: typed.type }),
    ...(typed.prefix && { numPrefix: typed.prefix }),
  };
  const tr = state.tr.delete($from.start(), $from.start() + m[0].length);
  const range = tr.doc.resolve($from.start()).blockRange();
  const wrapping = range && findWrapping(range, listType, attrs);
  if (!range || !wrapping) return false;
  tr.wrap(range, wrapping);
  if (joins) tr.join(range.start);
  // Two transactions, so that recording marks the new paragraph alone; one undo gives the
  // typed marker back.
  closeGroup(tr);
  editor.view.dispatch(inStep(tr, tr.time));
  editor.chain().command((props) => { inStep(props.tr, tr.time); return true; }).splitListItem('listItem').run();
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
    closeGroup(tr);
    tr.delete($from.start(), $from.end());
    return true;
  }).splitBlock().command(({ tr }) => {
    // Drawn after the split, which would carry it on.
    tr.setNodeAttribute($from.before(), 'borderBottom', borderBottom);
    return true;
  }).run();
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
