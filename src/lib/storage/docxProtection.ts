// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';

// A DOCX's w:documentProtection the editor does not enforce (one switched off, or a kind it
// has no mode for), its attributes as read, carried to the next DOCX save. Forms, comments
// and read only are enforced (editRestriction.svelte.ts).

/** The kind a carried protection names (`w:edit`), or null when none is carried. */
export function docxProtectionKind(attrs: string | null): string | null {
  return attrs ? /\bw:edit="([^"]*)"/.exec(attrs)?.[1] ?? 'none' : null;
}

/** Whether `v` is w:documentProtection attributes as written: each value escaped, so it goes
 *  back into settings.xml as it is (a bare `&` or `<` from a crafted file would break it). */
export function isWordAttrs(v: string): boolean {
  return /^( w:\w+="(?:[^"<&]|&(?:amp|quot|lt|gt|apos|#\d+|#x[\da-fA-F]+);)*")+$/.test(v);
}

const KEY = docKey('edentext-docx-protection');

export function loadDocxProtection(): string | null {
  const v = docStore.getItem(KEY);
  return v && isWordAttrs(v) ? v : null;
}

export function saveDocxProtection(attrs: string | null): void {
  if (attrs) docStore.setItem(KEY, attrs);
  else docStore.removeItem(KEY);
}
