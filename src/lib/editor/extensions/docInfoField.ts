// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import { FORCE_PAGE_RECALC } from './pageBreaks';
import { LOCKED_ATTR } from './fieldLock';

// A document-information field: the title, author, subject, keywords or comments of File ▸
// Properties, or the file name. It shows the document's current value (`setDocInfo`, kept
// by App.svelte), `text` only where none is known (an export outside the app). DOCX TITLE,
// AUTHOR, SUBJECT, KEYWORDS, COMMENTS, FILENAME; ODF text:title, text:initial-creator, …

export const DOC_INFO_KINDS = ['title', 'author', 'subject', 'keywords', 'description', 'fileName'] as const;
export type DocInfoKind = (typeof DOC_INFO_KINDS)[number];
export type DocInfo = Record<DocInfoKind, string>;

const DOCX_INSTR: Record<DocInfoKind, string> = {
  title: 'TITLE', author: 'AUTHOR', subject: 'SUBJECT', keywords: 'KEYWORDS', description: 'COMMENTS', fileName: 'FILENAME',
};
const ODF_ELEMENT: Record<DocInfoKind, string> = {
  title: 'title', author: 'initial-creator', subject: 'subject', keywords: 'keywords', description: 'description', fileName: 'file-name',
};

let current: DocInfo | null = null;

// The file name a field shows: with its extension, or (`display: 'name'`) without.
function shown(kind: DocInfoKind, attrs: { display?: string | null; text?: string }, info: DocInfo | null): string {
  if (!info) return String(attrs.text ?? '');
  const value = info[kind] ?? '';
  return kind === 'fileName' && attrs.display === 'name' ? value.replace(/\.[^.]+$/, '') : value;
}

export function docInfoText(attrs: Record<string, unknown>): string {
  const kind = (DOC_INFO_KINDS as readonly string[]).includes(String(attrs.kind)) ? attrs.kind as DocInfoKind : 'title';
  return shown(kind, attrs as { display?: string | null; text?: string }, attrs.locked ? null : current);
}

// The document's value of one property now, '' where none is known.
export function docInfoValue(kind: DocInfoKind): string {
  return current?.[kind] ?? '';
}

// True where a field of this kind would show nothing: its property is not set yet. The
// file name always has a value, so it never counts as missing.
export function docInfoMissing(kind: DocInfoKind): boolean {
  return kind !== 'fileName' && !docInfoValue(kind).trim();
}

// File ▸ Properties, opened by App.svelte; `focus` names the value whose input gets the cursor.
export const OPEN_DOC_PROPERTIES_EVENT = 'edentext:doc-properties';
// A field was inserted whose property is still empty: App.svelte says so.
export const DOC_INFO_EMPTY_EVENT = 'edentext:doc-info-empty';
export const openDocProperties = (focus?: DocInfoKind): void => {
  window.dispatchEvent(new CustomEvent(OPEN_DOC_PROPERTIES_EVENT, { detail: { focus } }));
};

// Every field drawn anywhere on the page (body, open zone, a zone's plain copy) shows the
// new values; a leaf atom's DOM is its own, so this costs no document change.
export function setDocInfo(info: DocInfo, editor?: Editor | null): void {
  if (current && DOC_INFO_KINDS.every((k) => current![k] === info[k])) return;
  current = { ...info };
  refreshDocInfo(editor);
}

export function refreshDocInfo(editor?: Editor | null): void {
  if (typeof document === 'undefined') return;
  let changed = false;
  for (const el of document.querySelectorAll<HTMLElement>('[data-docinfo-field]:not([data-locked])')) {
    const text = docInfoText({ kind: el.dataset.docinfoField, display: el.dataset.display ?? null, text: el.textContent ?? '' });
    if (el.textContent !== text) { el.textContent = text; changed = true; }
  }
  if (changed && editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(FORCE_PAGE_RECALC, true).setMeta('addToHistory', false));
}

// What an export writes: the field as the target format's own field, carrying the value now.
export function docInfoAsForeign(node: { attrs?: Record<string, unknown>; marks?: unknown[] }, format: 'docx' | 'odf') {
  const attrs = node.attrs ?? {};
  const kind = (DOC_INFO_KINDS as readonly string[]).includes(String(attrs.kind)) ? attrs.kind as DocInfoKind : 'title';
  const text = docInfoText(attrs);
  const el = ODF_ELEMENT[kind];
  const display = kind === 'fileName' ? ` text:display="${attrs.display === 'name' ? 'name' : 'name-and-extension'}"` : '';
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Locked: ODF's text:fixed; the DOCX export writes `locked` as w:fldLock.
  const fixed = attrs.locked ? ' text:fixed="true"' : '';
  const code = format === 'docx' ? `${DOCX_INSTR[kind]} \\* MERGEFORMAT` : `<text:${el}${fixed}${display}>${esc}</text:${el}>`;
  return { type: 'foreignField', attrs: { format, code, text, ...(attrs.locked ? { locked: true } : {}) }, ...(node.marks ? { marks: node.marks } : {}) };
}

// A DOCX instruction or ODF element that is one of these fields, else null. A DOCX field
// setting a new value (TITLE "x") or a full path (FILENAME \p) stays a foreign field.
export function docInfoOfDocx(instr: string): DocInfoKind | null {
  const m = /^\s*([A-Z]+)\s*((?:\\\*\s*[^\s\\]+\s*)*)$/i.exec(instr);
  if (!m) return null;
  const kind = DOC_INFO_KINDS.find((k) => DOCX_INSTR[k] === m[1].toUpperCase());
  return kind ?? null;
}

export function docInfoOfOdf(localName: string, display: string | null): { kind: DocInfoKind; display: string | null } | null {
  const kind = DOC_INFO_KINDS.find((k) => ODF_ELEMENT[k] === localName);
  if (!kind) return null;
  if (kind !== 'fileName') return { kind, display: null };
  // A path has no meaning for a file in a browser: only the name forms are this field.
  if (display === 'path') return null;
  return { kind, display: display === 'name' ? 'name' : null };
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    docInfoField: {
      insertDocInfoField: (kind: DocInfoKind) => ReturnType;
    };
  }
}

export const DocInfoField = Node.create({
  name: 'docInfoField',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      kind: {
        default: 'title',
        parseHTML: (el) => el.getAttribute('data-docinfo-field') || 'title',
        renderHTML: (attrs) => ({ 'data-docinfo-field': attrs.kind }),
      },
      display: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-display'),
        renderHTML: (attrs) => (attrs.display ? { 'data-display': attrs.display } : {}),
      },
      locked: LOCKED_ATTR,
      // The value the file cached, shown where the document's own is not known (or locked).
      text: {
        default: '',
        parseHTML: (el) => el.textContent ?? '',
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-docinfo-field]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), docInfoText(node.attrs)];
  },

  renderText({ node }) {
    return docInfoText(node.attrs);
  },

  addCommands() {
    return {
      insertDocInfoField: (kind) => ({ commands, state }) => {
        const marks = (state.storedMarks ?? state.selection.$to.marks()).map((m) => ({ type: m.type.name, attrs: m.attrs }));
        return commands.insertContent({
          type: this.name,
          attrs: { kind, text: current?.[kind] ?? '' },
          ...(marks.length ? { marks } : {}),
        });
      },
    };
  },
});
