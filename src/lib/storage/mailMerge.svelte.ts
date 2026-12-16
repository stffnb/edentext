// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { docKey, docStore } from './docScope';
import { setMergeRecord } from '../editor/extensions/mergeField';
import type { MergeSource } from '../utils/mailMerge';

// The open document's mail-merge data source and preview (docs/architecture/mail-merge.md).
// The source is the app's, kept beside the document in this browser and never written into
// its file; one too big for the store stays for the session. The preview is never stored.

const KEY = docKey('edentext-mail-merge');

function load(): MergeSource | null {
  try {
    const s = JSON.parse(docStore.getItem(KEY) ?? 'null');
    return s && Array.isArray(s.fields) && Array.isArray(s.records) ? s : null;
  } catch {
    return null;
  }
}

let source = $state<MergeSource | null>(load());
let preview = $state(false);
let index = $state(0);

export const mailMerge = {
  get source() { return source; },
  get preview() { return preview; },
  get index() { return index; },
};

function show(editor?: Editor | null): void {
  setMergeRecord(preview && source ? source.records[index] ?? null : null, editor);
}

export function setMergeSource(next: MergeSource | null, editor?: Editor | null): void {
  source = next;
  index = 0;
  if (!next) preview = false;
  try {
    if (next) docStore.setItem(KEY, JSON.stringify(next));
    else docStore.removeItem(KEY);
  } catch {
    docStore.removeItem(KEY);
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
