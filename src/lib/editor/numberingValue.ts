// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';
import { askText } from '../components/PromptDialog.svelte';
import { t } from '../i18n/i18n.svelte';
import { holdSelection } from './held';
import { listPartsJoined } from './extensions/listParts';
import { listStyleNameAt, numberingAt, setNumberingValue } from './extensions/listStyle';
import { effectiveListLevel } from '../styles/listStyles';
import type { StyleSheet } from '../styles/styleSheet';
import { chainTopKey, effectiveOrderedDef, NO_NUMBER, numAffixes, orderedTypeAttr } from '../utils/orderedListTypes';

const sheetOf = (editor: Editor): StyleSheet | undefined =>
  editor.extensionManager.extensions.find((e) => e.name === 'listStyle')?.options.sheet?.();

/** Set Numbering Value… (context menu, both numbering menus): asks the number the item at
 *  the caret shows, the one it shows now offered. */
export async function askNumberingValue(editor: Editor): Promise<void> {
  const sheet = sheetOf(editor);
  const at = numberingAt(editor.state, sheet);
  if (!at) return;
  const raw = await askText(t().contextMenu.numberingValueLabel, String(at.value), '', holdSelection(editor));
  if (raw == null || !/^\s*\d+\s*$/.test(raw)) return;
  const whole = listPartsJoined(editor.state);
  if (whole) editor.view.dispatch(whole);
  const tr = setNumberingValue(editor.state, Number(raw));
  if (tr) editor.view.dispatch(tr.scrollIntoView());
  editor.commands.focus();
}

// `#` stands for the number in a number format ("(#)", "§ #", "Step #:").
export const NUMBER_HOLDER = '#';

// The innermost ordered list at the selection, with its depth among lists.
export function orderedListAt(state: EditorState): { pos: number; node: PmNode; depth0: number } | null {
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name !== 'orderedList') continue;
    let depth0 = 0;
    for (let e = d - 1; e > 0; e--) if (/^(bullet|ordered)List$/.test($from.node(e).type.name)) depth0++;
    return { pos: $from.before(d), node, depth0 };
  }
  return null;
}

// The list's numbering as it shows, a named list style's level included.
function shownAt(state: EditorState, sheet?: StyleSheet) {
  const at = orderedListAt(state);
  if (!at) return null;
  const style = sheet?.list[listStyleNameAt(state) ?? ''] ?? null;
  const own = effectiveListLevel(at.node.attrs, true, style, at.depth0 + 1);
  const type = own.chainTop ?? own.listStyleType;
  return { ...at, own, type, styled: !!style && !at.node.attrs.listStyleType, fixed: type === NO_NUMBER };
}

/** The list's label as a format with `#` for the number; a level without one has only its text. */
export function numberFormatAt(state: EditorState, sheet?: StyleSheet): string | null {
  const at = shownAt(state, sheet);
  if (!at) return null;
  const { prefix, suffix } = numAffixes(at.own, effectiveOrderedDef(at.type, at.depth0));
  return prefix + (at.fixed ? '' : NUMBER_HOLDER) + suffix;
}

/** Sets the text around the list's number from a format holding one `#`; the type's own
 *  suffix and no prefix go back to null, so a plain list keeps no attrs. A level without a
 *  number takes any text, and counts in the default way once a `#` is in it. */
export function setNumberFormat(state: EditorState, format: string, sheet?: StyleSheet): Transaction | null {
  const at = shownAt(state, sheet);
  if (!at) return null;
  const { attrs } = at.node;
  const i = format.indexOf(NUMBER_HOLDER);
  if (at.fixed && i < 0) return state.tr.setNodeMarkup(at.pos, undefined, { ...attrs, ...(at.styled ? { listStyleType: NO_NUMBER } : {}), numPrefix: format || null, numSuffix: null });
  if (i < 0 || format.indexOf(NUMBER_HOLDER, i + 1) >= 0) return null;
  const type = !at.fixed || chainTopKey(attrs) ? attrs.listStyleType : at.styled ? 'decimal' : orderedTypeAttr('decimal', at.depth0);
  const def = effectiveOrderedDef(at.fixed ? type : at.type, at.depth0);
  const prefix = format.slice(0, i);
  const suffix = format.slice(i + 1);
  // Over a style's own label text the type's plain suffix has to be said.
  const plain = suffix === def.numSuffix && (prefix || !at.styled || at.fixed || (at.own.numPrefix ?? at.own.numSuffix) == null);
  return state.tr.setNodeMarkup(at.pos, undefined, {
    ...attrs,
    ...(at.fixed ? { listStyleType: type, chainTop: null } : {}),
    numPrefix: prefix || null,
    numSuffix: plain ? null : suffix,
  });
}

/** Number Format… (both numbering menus, the context menu): the text before and after the
 *  number, typed around a `#`. */
export async function askNumberFormat(editor: Editor): Promise<void> {
  const sheet = sheetOf(editor);
  const current = numberFormatAt(editor.state, sheet);
  if (current == null) return;
  const raw = await askText(t().contextMenu.numberFormatLabel, current, '', holdSelection(editor));
  if (raw == null) return;
  const whole = listPartsJoined(editor.state);
  if (whole) editor.view.dispatch(whole);
  const tr = setNumberFormat(editor.state, raw, sheet);
  if (tr) editor.view.dispatch(tr);
  editor.commands.focus();
}
