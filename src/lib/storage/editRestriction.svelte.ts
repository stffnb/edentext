// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';
import { isWordAttrs } from './docxProtection';
import { viewOnly } from './hostConfig.svelte';

// What the document lets a reader change (Review ▸ Restrict Editing): nothing, comments, or
// the form controls alone. Recording changes under protection is the record lock
// (trackChanges.svelte.ts). docs/architecture/protection.md.

export type RestrictionMode = 'readOnly' | 'comments' | 'forms';
/** What the Restrict Editing dialog offers: the modes plus recording under the record lock. */
export type RestrictKind = RestrictionMode | 'tracked';
export const RESTRICTION_MODES: readonly RestrictionMode[] = ['forms', 'comments', 'readOnly'];

/** `key` is the password's SHA-256 (base64), as for the record lock; `word` a DOCX hash
 *  (`w:hash`, `w:salt`, … as written), read from a file or made with the key. */
export type EditRestriction = { mode: RestrictionMode; key?: string; word?: string };

/** Asks the app to open the Restrict Editing dialog. */
export const OPEN_RESTRICT_EDITING_EVENT = 'edentext-open-restrict-editing';

const KEY = docKey('edentext-edit-restriction');

export function isRestriction(v: unknown): v is EditRestriction {
  const r = v as EditRestriction | null;
  return !!r && typeof r === 'object' && RESTRICTION_MODES.includes(r.mode)
    && (r.key === undefined || typeof r.key === 'string') && (r.word === undefined || r.word === '' || isWordAttrs(r.word));
}

function stored(): EditRestriction | null {
  try {
    const v = JSON.parse(docStore.getItem(KEY) ?? 'null');
    return isRestriction(v) ? v : null;
  } catch {
    return null;
  }
}

let current = $state<EditRestriction | null>(stored());

export function editRestriction(): EditRestriction | null {
  return current;
}

/** The document's own mode, or null. */
export function restrictionMode(): RestrictionMode | null {
  return current?.mode ?? null;
}

/** The mode edits are held to: an embedding host's `readOnly` goes above the document's own. */
export function modeInForce(): RestrictionMode | null {
  return viewOnly() ? 'readOnly' : restrictionMode();
}

export function setEditRestriction(next: EditRestriction | null): void {
  current = next;
  if (next) docStore.setItem(KEY, JSON.stringify(next));
  else docStore.removeItem(KEY);
}

/** Whether a protection (this one or the record lock) asks for a password to lift it. */
export function hasPassword(p: { key?: string; word?: string }): boolean {
  return !!p.key || /\bw:(hash|hashValue)="[^"]+"/.test(p.word ?? '');
}
