// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The document's style sheet as a reactive singleton (same shape as i18n.svelte.ts):
// components read styleSheet() in a template or $derived and re-render when it is
// replaced. Persisted to localStorage like the other document side-cars.

import { builtinStyleSheet, DEFAULT_STYLE, mergeStoredSheet, setFontClasses, STYLE_SHEET_VERSION, type Style, type StyleFamily, type StyleSheet } from './styleSheet';
import type { TableStyle } from './tableStyles';
import type { ListStyle } from './listStyles';
import type { OutlineNumbering } from './outlineNumbering';
import { docKey, docStore } from '../storage/docScope';

const STORAGE_KEY = docKey('edentext-styles');

function load(): StyleSheet {
  const raw = docStore.getItem(STORAGE_KEY);
  if (!raw) return builtinStyleSheet();
  try {
    return mergeStoredSheet(JSON.parse(raw));
  } catch {
    return builtinStyleSheet();
  }
}

const initial = load();
setFontClasses(initial.fontClasses);
let current = $state<StyleSheet>(initial);

export function styleSheet(): StyleSheet {
  return current;
}

export function setStyleSheet(next: StyleSheet): void {
  // The declared classes always come last: a session compares and sends sheets as JSON,
  // and an importer or a peer may hand them over in another order.
  const { fontClasses, ...rest } = next;
  current = next = fontClasses ? { ...rest, fontClasses } : rest;
  setFontClasses(next.fontClasses);
  docStore.setItem(STORAGE_KEY, JSON.stringify({ v: STYLE_SHEET_VERSION, ...next }));
}

// Gallery-only, not persisted: whether it lists the deep heading levels too.
let allStyles = $state(false);

export function showAllStyles(): boolean {
  return allStyles;
}

export function toggleAllStyles(): void {
  allStyles = !allStyles;
}

// Replace one style (add or edit) — everything using it re-renders via styleCss.
export function putStyle(style: Style, family: StyleFamily = 'paragraph'): void {
  const key = family === 'table' || family === 'list' ? 'paragraph' : family;
  setStyleSheet({ ...current, [key]: { ...current[key], [style.name]: style } });
}

// Table styles have their own shape and no inheritance, so they get their own pair.
export function putTableStyle(style: TableStyle): void {
  setStyleSheet({ ...current, table: { ...current.table, [style.name]: style } });
}

export function deleteTableStyle(name: string): void {
  if (current.table[name]?.builtin) return;
  const table = { ...current.table };
  delete table[name];
  setStyleSheet({ ...current, table });
}

export function renameTableStyle(from: string, to: string): void {
  const style = current.table[from];
  if (!style || from === to || current.table[to]) return;
  const table = { ...current.table };
  delete table[from];
  table[to] = { ...style, name: to, builtin: undefined };
  setStyleSheet({ ...current, table });
}

// List styles likewise: flat family, own shape (listStyles.ts).
export function putListStyle(style: ListStyle): void {
  setStyleSheet({ ...current, list: { ...current.list, [style.name]: style } });
}

export function deleteListStyle(name: string): void {
  if (current.list[name]?.builtin) return;
  const list = { ...current.list };
  delete list[name];
  setStyleSheet({ ...current, list });
}

export function renameListStyle(from: string, to: string): void {
  const style = current.list[from];
  if (!style || from === to || current.list[to]) return;
  const list = { ...current.list };
  delete list[from];
  list[to] = { ...style, name: to, builtin: undefined };
  setStyleSheet({ ...current, list });
}

// The chapter numbering; null switches it off.
export function setOutline(outline: OutlineNumbering | null): void {
  setStyleSheet({ ...current, outline });
}

// The other family's styles with a DOCX link to `from` (docxStyleFlags.ts) naming `to`, or none.
const relinked = (styles: Record<string, Style>, from: string, to?: string): Record<string, Style> =>
  Object.fromEntries(Object.entries(styles).map(([name, s]) => [name, s.docx?.link === from ? { ...s, docx: { ...s.docx, link: to } } : s]));

// Rename a style and re-point everything that referenced it (children, next-styles).
// Blocks keep their own `styleName`; the caller retags them.
export function renameStyle(from: string, to: string, family: StyleFamily = 'paragraph'): void {
  if (family === 'table') return renameTableStyle(from, to);
  if (family === 'list') return renameListStyle(from, to);
  if (family === 'character') return renameCharacterStyle(from, to);
  const style = current.paragraph[from];
  if (!style || from === to || current.paragraph[to]) return;
  const paragraph: Record<string, Style> = {};
  for (const [name, s] of Object.entries(current.paragraph)) {
    if (name === from) continue;
    paragraph[name] = { ...s, parent: s.parent === from ? to : s.parent, next: s.next === from ? to : s.next };
  }
  paragraph[to] = { ...style, name: to, builtin: undefined };
  setStyleSheet({ ...current, paragraph, character: relinked(current.character, from, to) });
}

// Delete a style; its children re-parent to its own parent, as in LibreOffice.
export function deleteStyle(name: string): void {
  const style = current.paragraph[name];
  if (!style || style.builtin) return;
  const paragraph: Record<string, Style> = {};
  for (const [key, s] of Object.entries(current.paragraph)) {
    if (key === name) continue;
    paragraph[key] = {
      ...s,
      parent: s.parent === name ? style.parent : s.parent,
      next: s.next === name ? style.next ?? DEFAULT_STYLE : s.next,
    };
  }
  setStyleSheet({ ...current, paragraph });
}

// Restore a built-in to its factory definition.
export function resetStyle(name: string, family: StyleFamily = 'paragraph'): void {
  const base = builtinStyleSheet();
  if (family === 'table') {
    const factory = base.table[name];
    if (factory) putTableStyle(factory);
    return;
  }
  if (family === 'list') {
    const factory = base.list[name];
    if (factory) putListStyle(factory);
    return;
  }
  const factory = (family === 'character' ? base.character : base.paragraph)[name];
  if (factory) putStyle(factory, family);
}

// Character styles have no children to re-parent, so removal is a plain delete.
export function deleteCharacterStyle(name: string): void {
  if (current.character[name]?.builtin) return;
  const character = { ...current.character };
  delete character[name];
  setStyleSheet({ ...current, character, paragraph: relinked(current.paragraph, name) });
}

function renameCharacterStyle(from: string, to: string): void {
  const style = current.character[from];
  if (!style || from === to || current.character[to]) return;
  const character: Record<string, Style> = {};
  for (const [name, s] of Object.entries(current.character)) {
    if (name === from) continue;
    character[name] = { ...s, parent: s.parent === from ? to : s.parent };
  }
  character[to] = { ...style, name: to, builtin: undefined };
  setStyleSheet({ ...current, character, paragraph: relinked(current.paragraph, from, to) });
}
