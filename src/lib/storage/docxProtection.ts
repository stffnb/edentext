import { docKey, docStore } from './docScope';

// A DOCX's w:documentProtection of a kind the editor does not enforce (read only, comments,
// forms, or one switched off), its attributes as read, carried to the next DOCX save so the
// file stays protected in Word. The editor itself lets the document be edited.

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
