// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { docKey, docDisk } from './docScope';
import { setMergeColumns, setMergeRecord } from '../editor/extensions/mergeField';
import { refreshUserFields } from '../editor/extensions/userFields';
import type { MergeSource } from '../utils/mailMerge';

// The open document's mail-merge data source and preview (docs/architecture/mail-merge.md).
// The source is the app's, kept beside the document in this browser and never written into
// its file; one too big for the store stays for the session. The preview is never stored.

const KEY = docKey('edentext-mail-merge');

function load(): MergeSource | null {
  try {
    const s = JSON.parse(docDisk.getItem(KEY) ?? 'null');
    return s && Array.isArray(s.fields) && Array.isArray(s.records) ? s : null;
  } catch {
    return null;
  }
}

const stored = load();
let source = $state<MergeSource | null>(stored);
let preview = $state(false);
let index = $state(0);
setMergeColumns(stored?.fields ?? []);

export const mailMerge = {
  get source() { return source; },
  get preview() { return preview; },
  get index() { return index; },
  /** The record the preview shows, else null. */
  get record() { return preview ? source?.records[index] ?? null : null; },
};

// The fields show the record, then the conditions reading its columns.
function show(editor?: Editor | null): void {
  setMergeColumns(source?.fields ?? []);
  setMergeRecord(preview && source ? source.records[index] ?? null : null, editor);
  refreshUserFields(editor);
}

export function setMergeSource(next: MergeSource | null, editor?: Editor | null): void {
  source = next;
  index = 0;
  if (!next) preview = false;
  try {
    if (next) docDisk.setItem(KEY, JSON.stringify(next));
    else docDisk.removeItem(KEY);
  } catch {
    docDisk.removeItem(KEY);
  }
  show(editor);
}

export function setMergePreview(on: boolean, editor?: Editor | null): void {
  preview = on && !!source?.records.length;
  show(editor);
}

// The record shown, clamped to the source; 0-based.
export function goToRecord(i: number, editor?: Editor | null): void {
  const last = Math.max(0, (source?.records.length ?? 1) - 1);
  index = Math.min(last, Math.max(0, Math.round(i) || 0));
  show(editor);
}
