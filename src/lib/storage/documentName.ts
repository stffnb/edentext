// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PmNode } from '@tiptap/pm/model';
import { COVER_BOOKMARK } from '../templates/builders';
import { docKey, docStore } from './docScope';

// The user-visible document name (without the .odt extension). Drives the
// suggested filename on save; empty falls back to the name derived from the title or first heading.

const KEY = docKey('edentext-doc-name');

export function loadDocName(): string {
  return docStore.getItem(KEY) ?? '';
}

export function saveDocName(name: string): void {
  docStore.setItem(KEY, name);
}

// Drop a trailing .odt or .ott (case-insensitive) so the field shows just the name.
export function stripOdtExtension(name: string): string {
  return name.replace(/\.o[dt]t$/i, '');
}

// The document name a file gives it, opened or saved under: its name without the extension.
export function docNameOfFile(fileName: string): string {
  return stripOdtExtension(fileName).replace(/\.(?:odm|do[ct][xm]|txt|md|markdown|html?|rtf)$/i, '');
}

// A node as the saved JSON or the live document holds it, so both name a document alike.
type Json = { type?: string; attrs?: Record<string, unknown>; text?: string; marks?: { type?: string; attrs?: Record<string, unknown> }[]; content?: Json[] };
const typeOf = (n: { type?: unknown }) => (typeof n.type === 'string' ? n.type : (n.type as { name?: string } | undefined)?.name);
const childrenOf = (n: Json | PmNode): readonly (Json | PmNode)[] => (Array.isArray(n.content) ? n.content : (n as PmNode).content?.content) ?? [];

// A block's text as one line, without what is recorded as deleted; a title field shows the
// document's `title`, a locked one its own text.
const lineOf = (block: Json | PmNode, title: string) => childrenOf(block)
  .map((n) => (n.marks?.some((m) => typeOf(m) === 'deletion') ? '' : typeOf(n) === 'text' ? n.text ?? ''
    : typeOf(n) === 'docInfoField' && n.attrs?.kind === 'title' ? String((n.attrs.locked ? n.attrs.text : title) ?? '') : ' ')).join('').trim();
const isCoverTitle = (block: Json | PmNode) => childrenOf(block)
  .some((n) => n.marks?.some((m) => typeOf(m) === 'bookmark' && m.attrs?.name === COVER_BOOKMARK));

// The save filename from the first Title paragraph or cover page title with text, else the
// `title` in the document's properties, else the first heading with text (sanitized, 50 chars
// at most); `document.odt` without any.
export function deriveFilename(doc: Json | PmNode, title = ''): string {
  let heading = '';
  for (const block of childrenOf(doc)) {
    const titled = block.attrs?.styleName === 'Title' || isCoverTitle(block);
    if (!titled && (heading || typeOf(block) !== 'heading')) continue;
    const line = lineOf(block, title);
    if (titled && slug(line)) return `${slug(line)}.odt`;
    if (!titled) heading = line;
  }
  return `${slug(title) || slug(heading) || 'document'}.odt`;
}

// Letters and digits of any script; cut between characters, not within one.
const slug = (line: string) => [...line.normalize('NFC')].slice(0, 50).join('').replace(/[^\p{L}\p{M}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-');

// Strip filesystem-illegal characters; keep spaces so user-typed titles read
// naturally (unlike the heading slug, which hyphenates).
export function sanitizeNameForFile(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim();
}

export type DocumentFormat = 'odt' | 'docx';

// The format the open document round-trips in. Absent at the .odt default, so only a
// document that came in as .docx writes anything.
const FORMAT_KEY = docKey('edentext-doc-format');

export function loadDocFormat(): DocumentFormat {
  return docStore.getItem(FORMAT_KEY) === 'docx' ? 'docx' : 'odt';
}

export function saveDocFormat(format: DocumentFormat): void {
  if (format === 'docx') docStore.setItem(FORMAT_KEY, format);
  else docStore.removeItem(FORMAT_KEY);
}

// Whether the open document is password-protected. The password itself is never
// stored, so after a reload this is what makes the first save ask for it again.
const PROTECTED_KEY = docKey('edentext-doc-protected');

export function loadDocProtected(): boolean {
  return docStore.getItem(PROTECTED_KEY) === '1';
}

export function saveDocProtected(on: boolean): void {
  if (on) docStore.setItem(PROTECTED_KEY, '1');
  else docStore.removeItem(PROTECTED_KEY);
}

// Whether the document has changes no file holds, so the mark is there after a reload too.
const UNSAVED_KEY = docKey('edentext-doc-unsaved');

export function loadDocUnsaved(): boolean {
  return docStore.getItem(UNSAVED_KEY) === '1';
}

export function saveDocUnsaved(on: boolean): void {
  if (on) docStore.setItem(UNSAVED_KEY, '1');
  else docStore.removeItem(UNSAVED_KEY);
}

// The file the document was last opened from or saved to: its recent-files id (the
// handle lives in that store's IndexedDB) and its modification time then, so a reload
// keeps Save writing there and a save notices the file changed elsewhere.
const FILE_KEY = docKey('edentext-doc-file');

export type DocFile = { id: string; modified: number };

export function loadDocFile(): DocFile | null {
  try {
    const f = JSON.parse(docStore.getItem(FILE_KEY) ?? 'null');
    return f && typeof f.id === 'string' && typeof f.modified === 'number' ? f : null;
  } catch {
    return null;
  }
}

export function saveDocFile(file: DocFile | null): void {
  if (file) docStore.setItem(FILE_KEY, JSON.stringify(file));
  else docStore.removeItem(FILE_KEY);
}
