import { docKey, docStore } from './docScope';

// A DOCX's w:documentProtection the editor does not enforce (one switched off, or a kind it
// has no mode for), its attributes as read, carried to the next DOCX save. Forms, comments
// and read only are enforced (editRestriction.svelte.ts).

/** The kind a carried protection names (`w:edit`), or null when none is carried. */
export function docxProtectionKind(attrs: string | null): string | null {
  return attrs ? /\bw:edit="([^"]*)"/.exec(attrs)?.[1] ?? 'none' : null;
}

const KEY = docKey('edentext-docx-protection');

export function loadDocxProtection(): string | null {
  const v = docStore.getItem(KEY);
  return v && /^( w:[\w]+="[^"<]*")+$/.test(v) ? v : null;
}

export function saveDocxProtection(attrs: string | null): void {
  if (attrs) docStore.setItem(KEY, attrs);
  else docStore.removeItem(KEY);
}
