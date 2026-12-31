// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { t } from '../i18n/i18n.svelte';
import { askText } from './PromptDialog.svelte';
import { holdSelection } from '../editor/held';
import { mailMerge, setMergeSource } from '../storage/mailMerge.svelte';
import { readMergeSource, mergeDocument } from '../utils/mailMerge';
import { loadDocProperties } from '../storage/docProperties';
import { loadDocName } from '../storage/documentName';
import { keepMergedCopy } from '../collab/leave';
import { openDocument } from '../storage/docScope';

// The mail-merge actions both chromes run (the ribbon's Mail Merge group, the island's
// References tools); docs/architecture/mail-merge.md.

export function pickMergeSource(editor: Editor | null): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.csv,.tsv,.txt,.xlsx,.ods,text/csv';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const next = readMergeSource(file.name, new Uint8Array(await file.arrayBuffer()));
      if (!next.fields.length) return alert(t().mailMerge.sourceEmpty);
      setMergeSource(next, editor);
    } catch (err) {
      console.error('[mail merge] Could not read', file.name, err);
      alert(t().mailMerge.sourceFailed);
    }
  };
  input.click();
}

export async function askMergeField(editor: Editor | null): Promise<void> {
  if (!editor) return;
  const name = await askText(t().mailMerge.fieldPrompt, '', '', holdSelection(editor));
  if (name?.trim()) editor.chain().focus().insertMergeField(name).run();
}

let merging = false;

// One copy per record as a new document of this browser, which the tab then opens.
export async function mergeToNewDocument(editor: Editor | null): Promise<void> {
  const source = mailMerge.source;
  if (!editor || !source?.records.length || merging) return;
  merging = true;
  const name = `${loadDocName() || t().app.untitled} (${t().mailMerge.merged})`;
  const id = await keepMergedCopy(editor, mergeDocument(editor.getJSON(), source, loadDocProperties().variables), name).finally(() => { merging = false; });
  if (id == null) alert(t().mailMerge.mergeFailed);
  else openDocument(id);
}
