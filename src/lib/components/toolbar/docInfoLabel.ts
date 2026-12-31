// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Messages } from '../../i18n/locales/en';
import { t } from '../../i18n/i18n.svelte';
import { holdSelection } from '../../editor/held';
import { DOC_INFO_EMPTY_EVENT, docInfoMissing, type DocInfoKind } from '../../editor/extensions/docInfoField';
import type { Editor } from '@tiptap/core';
import { askText } from '../PromptDialog.svelte';

// The name of a document-information field: the property's own label in File ▸ Properties.
export function docInfoName(m: Messages, kind: DocInfoKind): string {
  return kind === 'fileName' ? m.fields.fileName : kind === 'title' ? m.docProps.docTitle : m.docProps[kind];
}

export const docInfoLabel = (kind: DocInfoKind): string => docInfoName(t(), kind);

/** Field ▸ Placeholder…: asks for its text, then puts the field at the cursor. */
export async function insertPlaceholder(editor: Editor | null | undefined): Promise<void> {
  if (!editor) return;
  const text = (await askText(t().fields.placeholderPrompt, '', '', holdSelection(editor)))?.trim();
  if (text) editor.chain().focus().insertPlaceholderField(text).run();
}

/** Field ▸ <property>: the field goes in either way; an empty property gets a notice. */
export function insertDocInfo(editor: Editor | null | undefined, kind: DocInfoKind): void {
  if (!editor?.chain().focus().insertDocInfoField(kind).run()) return;
  if (docInfoMissing(kind)) window.dispatchEvent(new CustomEvent(DOC_INFO_EMPTY_EVENT, { detail: { kind } }));
}
