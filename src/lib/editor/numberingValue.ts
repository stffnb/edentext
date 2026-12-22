// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';
import { askText } from '../components/PromptDialog.svelte';
import { t } from '../i18n/i18n.svelte';
import { numberingAt, setNumberingValue } from './extensions/listStyle';
import { chainTopKey, effectiveOrderedDef, NO_NUMBER, numAffixes, orderedTypeAttr } from '../utils/orderedListTypes';

/** Set Numbering Value… (context menu, both numbering menus): asks the number the item at
 *  the caret shows, the one it shows now offered. */
export async function askNumberingValue(editor: Editor): Promise<void> {
  const sheet = editor.extensionManager.extensions.find((e) => e.name === 'listStyle')?.options.sheet?.();
  const at = numberingAt(editor.state, sheet);
  if (!at) return;
  const raw = await askText(t().contextMenu.numberingValueLabel, String(at.value));
  if (raw == null || !/^\s*\d+\s*$/.test(raw)) return;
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

const showsNoNumber = (list: PmNode) => (chainTopKey(list.attrs) ?? list.attrs.listStyleType) === NO_NUMBER;

/** The list's label as a format with `#` for the number. */
export function numberFormatAt(state: EditorState): string | null {
  const at = orderedListAt(state);
  if (!at) return null;
  const { prefix, suffix } = numAffixes(at.node.attrs, effectiveOrderedDef(at.node.attrs.listStyleType, at.depth0));
  if (showsNoNumber(at.node)) return prefix + suffix;
  return prefix + NUMBER_HOLDER + suffix;
}

/** Sets the text around the list's number from a format holding one `#`; the type's own
 *  suffix and no prefix go back to null, so a plain list keeps no attrs. */
export function setNumberFormat(state: EditorState, format: string): Transaction | null {
  const at = orderedListAt(state);
  const i = format.indexOf(NUMBER_HOLDER);
  if (at && i < 0 && showsNoNumber(at.node)) return state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, numPrefix: format || null, numSuffix: null });
  if (!at || i < 0 || format.indexOf(NUMBER_HOLDER, i + 1) >= 0) return null;
  // A number put into a label that had none counts in the default way.
  const fixed = showsNoNumber(at.node);
  const type = fixed ? (at.node.attrs.listStyleType === NO_NUMBER ? orderedTypeAttr('decimal', at.depth0) : at.node.attrs.listStyleType) : at.node.attrs.listStyleType;
  const def = effectiveOrderedDef(type, at.depth0);
  const prefix = format.slice(0, i);
  const suffix = format.slice(i + 1);
  return state.tr.setNodeMarkup(at.pos, undefined, {
    ...at.node.attrs,
    ...(fixed ? { listStyleType: type, chainTop: null } : {}),
    numPrefix: prefix || null,
    numSuffix: suffix === def.numSuffix ? null : suffix,
  });
}

/** Number Format… (both numbering menus, the context menu): the text before and after the
 *  number, typed around a `#`. */
export async function askNumberFormat(editor: Editor): Promise<void> {
  const current = numberFormatAt(editor.state);
  if (current == null) return;
  const raw = await askText(t().contextMenu.numberFormatLabel, current);
  if (raw == null) return;
  const tr = setNumberFormat(editor.state, raw);
  if (tr) editor.view.dispatch(tr);
  editor.commands.focus();
}
