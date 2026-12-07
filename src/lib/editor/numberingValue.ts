import type { Editor } from '@tiptap/core';
import { askText } from '../components/PromptDialog.svelte';
import { t } from '../i18n/i18n.svelte';
import { numberingAt, setNumberingValue } from './extensions/listStyle';

/** Set Numbering Value… (context menu, both numbering menus): asks the number the item at
 *  the caret shows, the one it shows now offered. */
export async function askNumberingValue(editor: Editor): Promise<void> {
  const at = numberingAt(editor.state);
  if (!at) return;
  const raw = await askText(t().contextMenu.numberingValueLabel, String(at.value));
  if (raw == null || !/^\s*\d+\s*$/.test(raw)) return;
  const tr = setNumberingValue(editor.state, Number(raw));
  if (tr) editor.view.dispatch(tr.scrollIntoView());
  editor.commands.focus();
}
